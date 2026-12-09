import { EventEmitter } from 'node:events';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SHELL_CWD_OUTPUT_LIMIT, SHELL_CWD_SCRIPT, parseShellCwd, shellCwd } from './shell-cwd';

describe('parseShellCwd', () => {
  it('accepts one absolute path with one newline', () => {
    expect(parseShellCwd('/etc/nginx\n')).toBe('/etc/nginx');
    expect(parseShellCwd('/\n')).toBe('/');
    expect(parseShellCwd('/home/dä mö/ü\n')).toBe('/home/dä mö/ü');
  });
  it('rejects everything else', () => {
    expect(parseShellCwd('')).toBeNull();
    expect(parseShellCwd('\n')).toBeNull();
    expect(parseShellCwd('/etc')).toBeNull();
    expect(parseShellCwd('/etc\n/var\n')).toBeNull();
    expect(parseShellCwd('/etc\n\n')).toBeNull();
    expect(parseShellCwd('/etc\r\n')).toBeNull();
    expect(parseShellCwd('/a\x85b\n')).toBeNull();
    expect(parseShellCwd('/a\x1bb\n')).toBeNull();
    expect(parseShellCwd('/a\x7fb\n')).toBeNull();
    expect(parseShellCwd(`/${'a'.repeat(4096)}\n`)).toBeNull();
    expect(parseShellCwd(`/${'a'.repeat(4095)}\n`)).toBe(`/${'a'.repeat(4095)}`);
    expect(parseShellCwd('/tmp/x (deleted)\n')).toBeNull();
    expect(parseShellCwd('etc/nginx\n')).toBeNull();
    expect(parseShellCwd('./x\n')).toBeNull();
  });
});

describe('SHELL_CWD_SCRIPT', () => {
  it('is the fixed one-line command', () => {
    expect(SHELL_CWD_SCRIPT).toBe('sh -c \'c=$SSH_CONNECTION; [ -n "$c" ] || exit 3; for p in /proc/[0-9]*; do pid=${p#/proc/}; [ "$pid" = "$$" ] && continue; [ -r "$p/environ" ] || continue; tr "\\0" "\\n" < "$p/environ" 2>/dev/null | grep -qxF "SSH_CONNECTION=$c" || continue; set -- $(sed "s/^.*) //" "$p/stat" 2>/dev/null); [ "$5" != 0 ] && [ "$4" = "$pid" ] || continue; d=$(readlink "/proc/$6/cwd" 2>/dev/null) || d=$(readlink "$p/cwd" 2>/dev/null) || continue; printf "%s\\n" "$d"; exit 0; done; exit 4\'');
  });
  it('is printable ASCII on one line with exactly two single quotes', () => {
    expect(SHELL_CWD_SCRIPT).toMatch(/^[\x20-\x7e]+$/);
    expect(SHELL_CWD_SCRIPT.split("'")).toHaveLength(3);
  });
});

class FakeChannel extends EventEmitter {
  stderr = new EventEmitter();
  signal = vi.fn();
  close = vi.fn();
}

function setup(timeoutMs?: number, allow: () => boolean = () => true) {
  const channel = new FakeChannel();
  let callback: ((error?: Error, stream?: never) => void) | undefined;
  const exec = vi.fn((_command: string, cb: typeof callback) => { callback = cb; });
  let cancel: (() => void) | undefined;
  const unregister = vi.fn();
  const register = vi.fn((fn: () => void) => { cancel = fn; return unregister; });
  const result = shellCwd({ exec } as never, allow, register, timeoutMs);
  return { channel, exec, result, register, unregister, open: () => callback?.(undefined, channel as never), fail: (error: Error) => callback?.(error), cancel: () => cancel?.() };
}
const reply = (channel: FakeChannel, data: string | Buffer, code = 0) => {
  channel.emit('data', Buffer.from(data)); channel.emit('exit', code); channel.emit('close');
};

describe('shellCwd', () => {
  afterEach(() => { vi.useRealTimers(); });

  it('runs the fixed script with exactly two exec arguments and returns the path', async () => {
    const t = setup();
    t.open(); reply(t.channel, '/etc/nginx\n');
    await expect(t.result).resolves.toBe('/etc/nginx');
    expect(t.exec).toHaveBeenCalledTimes(1);
    expect(t.exec.mock.calls[0]).toHaveLength(2);
    expect(t.exec.mock.calls[0][0]).toBe(SHELL_CWD_SCRIPT);
    expect(t.unregister).toHaveBeenCalled();
  });
  it('joins output split across chunks and multi-byte characters', async () => {
    const t = setup();
    t.open();
    const bytes = Buffer.from('/tmp/ä\n');
    t.channel.emit('data', bytes.subarray(0, 6)); t.channel.emit('data', bytes.subarray(6));
    t.channel.emit('exit', 0); t.channel.emit('close');
    await expect(t.result).resolves.toBe('/tmp/ä');
  });
  it.each([3, 4, 1])('is null for exit code %i', async code => {
    const t = setup(); t.open(); reply(t.channel, '/etc\n', code);
    await expect(t.result).resolves.toBeNull();
  });
  it('is null when the channel closes without an exit code', async () => {
    const t = setup(); t.open(); t.channel.emit('data', Buffer.from('/etc\n')); t.channel.emit('close');
    await expect(t.result).resolves.toBeNull();
  });
  it('is null when the lookup is not allowed before it starts and never execs', async () => {
    const t = setup(undefined, () => false);
    await expect(t.result).resolves.toBeNull();
    expect(t.exec).not.toHaveBeenCalled();
  });
  it('is null when the lookup stops being allowed at the end', async () => {
    let allowed = true;
    const t = setup(undefined, () => allowed);
    t.open(); allowed = false; reply(t.channel, '/etc\n');
    await expect(t.result).resolves.toBeNull();
  });
  it('is null on timeout and closes the channel', async () => {
    vi.useFakeTimers();
    const t = setup(3000);
    t.open();
    await vi.advanceTimersByTimeAsync(3000);
    await expect(t.result).resolves.toBeNull();
    expect(t.channel.close).toHaveBeenCalled();
  });
  it('is null on cancel and closes the channel', async () => {
    const t = setup(); t.open(); t.cancel();
    await expect(t.result).resolves.toBeNull();
    expect(t.channel.signal).toHaveBeenCalledWith('TERM');
    expect(t.channel.close).toHaveBeenCalled();
  });
  it('closes a channel that arrives after the end', async () => {
    const t = setup(); t.cancel(); await t.result;
    t.open();
    expect(t.channel.close).toHaveBeenCalled();
  });
  it('is null when the output exceeds the limit', async () => {
    const t = setup(); t.open();
    t.channel.emit('data', Buffer.alloc(SHELL_CWD_OUTPUT_LIMIT + 1, 'a'));
    await expect(t.result).resolves.toBeNull();
    expect(t.channel.close).toHaveBeenCalled();
  });
  it('is null for invalid UTF-8', async () => {
    const t = setup(); t.open(); reply(t.channel, Buffer.from([0x2f, 0xff, 0xfe, 0x0a]));
    await expect(t.result).resolves.toBeNull();
  });
  it('is null for output that does not parse', async () => {
    const t = setup(); t.open(); reply(t.channel, 'relative\n');
    await expect(t.result).resolves.toBeNull();
  });
  it('is null on an exec error, a channel error and a throwing exec', async () => {
    const a = setup(); a.fail(new Error('no channel'));
    await expect(a.result).resolves.toBeNull();
    const b = setup(); b.open(); b.channel.emit('error', new Error('broken'));
    await expect(b.result).resolves.toBeNull();
    const throwing = shellCwd({ exec: () => { throw new Error('disconnected'); } } as never, () => true, () => () => {});
    await expect(throwing).resolves.toBeNull();
  });
  it('reads and discards stderr', async () => {
    const t = setup(); t.open();
    t.channel.stderr.emit('data', Buffer.alloc(100_000));
    reply(t.channel, '/etc\n');
    await expect(t.result).resolves.toBe('/etc');
  });
});
