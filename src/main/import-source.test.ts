import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({ app: { getPath: () => 'C:\\Temp' }, dialog: {} }));

import { AppError } from '../shared/errors';
import { decodeImport, localTestUrl, PARSE_TIMEOUT_MS, parseInWorker, readImport, unlockImport } from './import-source';
import type { ImportDeps, WorkerLike } from './import-source';
import { parseImport } from './import-parse';
import { MAX_IMPORT_BYTES, MREMOTENG_DEFAULT_PASSWORD } from '../shared/import';
import { ImportSession } from './import-session';

const PUTTY_KEY = 'HKCU\\Software\\SimonTatham\\PuTTY\\Sessions';
const WINSCP_KEY = 'HKCU\\Software\\Martin Prikryl\\WinSCP 2\\Sessions';
const HOME = 'C:\\Users\\demo';
const utf16 = (text: string): Buffer => Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text, 'utf16le')]);
const PUTTY_TEXT = '[HKEY_CURRENT_USER\\Software\\SimonTatham\\PuTTY\\Sessions\\web%2001]\r\n"HostName"="10.0.0.1"\r\n"PortNumber"=dword:00000016\r\n';

/** In-memory files, a fake reg.exe that writes `exported` (or fails with `runError`) and logs of runs and removed paths. */
function fakeDeps(files: Record<string, Buffer> = {}, options: { exported?: Buffer; runError?: Record<string, unknown>; env?: Record<string, string>; size?: number } = {}) {
  const store = new Map(Object.entries(files));
  const removed: string[] = [];
  const made: string[] = [];
  const runs: { file: string; args: string[] }[] = [];
  const deps: ImportDeps = {
    registryImport: true,
    env: options.env ?? {},
    home: HOME,
    tempRoot: 'C:\\Temp',
    parse: async (source, text, home, pw) => {
      const { candidates, skipped, secrets } = parseImport(source, text, home, pw);
      return { preview: { candidates, skipped }, ...(secrets ? { secrets } : {}) };
    },
    showOpen: async () => ({ canceled: true, filePaths: [] }),
    run: async (file, args) => {
      runs.push({ file, args });
      if (options.runError) throw Object.assign(new Error('reg.exe failed'), options.runError);
      if (options.exported) store.set(args[2], options.exported);
    },
    fs: {
      mkdtemp: async prefix => { const dir = `${prefix}x`; made.push(dir); return dir; },
      stat: async path => {
        const bytes = store.get(path);
        if (!bytes) throw new Error('ENOENT');
        return { size: options.size ?? bytes.length };
      },
      readFile: async path => {
        const bytes = store.get(path);
        if (!bytes) throw new Error('ENOENT');
        return bytes;
      },
      rm: async path => { removed.push(path); },
    },
  };
  return { deps, removed, made, runs, store };
}

describe('decodeImport', () => {
  it('decodes UTF-16LE with BOM and drops the BOM', () => {
    expect(decodeImport(utf16('[Sessions]'))).toBe('[Sessions]');
  });

  it('decodes UTF-8 and drops a UTF-8 BOM, keeping umlauts', () => {
    expect(decodeImport(Buffer.from('\uFEFFHost Größe', 'utf8'))).toBe('Host Größe');
    expect(decodeImport(Buffer.from('Host plain', 'utf8'))).toBe('Host plain');
  });
});

describe('readImport from a file', () => {
  it('returns canceled when the dialog is dismissed', async () => {
    const { deps } = fakeDeps();
    await expect(readImport('openssh', null, new ImportSession(), deps)).resolves.toEqual({ canceled: true });
  });

  it('reads the chosen OpenSSH file and keeps its path in the preview', async () => {
    const file = join(HOME, '.ssh', 'config');
    const { deps } = fakeDeps({ [file]: Buffer.from('Host web\n  HostName 10.0.0.1\n') });
    deps.showOpen = async (_parent, options) => {
      expect(options.defaultPath).toBe(join(HOME, '.ssh', 'config'));
      return { canceled: false, filePaths: [file] };
    };
    const result = await readImport('openssh', null, new ImportSession(), deps);
    expect(result).toMatchObject({ canceled: false, preview: { source: 'openssh', file, candidates: [{ key: 'web', host: '10.0.0.1' }] } });
  });

  it('rejects a file above the size limit before reading it', async () => {
    const file = 'C:\\big.xml';
    const { deps } = fakeDeps({ [file]: Buffer.from('x') }, { size: MAX_IMPORT_BYTES + 1 });
    deps.showOpen = async () => ({ canceled: false, filePaths: [file] });
    await expect(readImport('mremoteng', null, new ImportSession(), deps)).rejects.toMatchObject({ code: 'core.importTooLarge' });
  });

  it('maps a read failure to importUnreadable', async () => {
    const { deps } = fakeDeps();
    deps.showOpen = async () => ({ canceled: false, filePaths: ['C:\\gone'] });
    await expect(readImport('openssh', null, new ImportSession(), deps)).rejects.toMatchObject({ code: 'core.importUnreadable' });
  });
});

describe('readImport from the registry', () => {
  it('exports the HKCU key to a temp file, reads it and removes the temp folder', async () => {
    const { deps, runs, removed, made, store } = fakeDeps({}, { exported: utf16(PUTTY_TEXT) });
    const result = await readImport('putty', null, new ImportSession(), deps);
    expect(runs).toHaveLength(1);
    expect(runs[0].file).toBe(join('C:\\Windows', 'System32', 'reg.exe'));
    expect(runs[0].args).toEqual(['export', PUTTY_KEY, join(made[0], 'export.reg'), '/y']);
    expect(store.has(join(made[0], 'export.reg'))).toBe(true);
    expect(result).toMatchObject({ canceled: false, preview: { source: 'putty', candidates: [{ key: 'web 01', host: '10.0.0.1', port: 22 }] } });
    expect(removed).toEqual(made);
  });

  it('returns an empty preview when the key is missing (normal reg.exe exit 1)', async () => {
    const { deps, removed, made } = fakeDeps({}, { runError: { code: 1 } });
    await expect(readImport('putty', null, new ImportSession(), deps)).resolves.toEqual({ canceled: false, preview: { source: 'putty', candidates: [], skipped: [] } });
    expect(removed).toEqual(made);
  });

  it.each([
    ['reg.exe missing (ENOENT)', { code: 'ENOENT' }],
    ['timeout (killed)', { code: 1, killed: true }],
    ['other failure without exit code', {}],
  ])('maps %s to importUnreadable and still removes the temp folder', async (_case, runError) => {
    const { deps, removed, made } = fakeDeps({}, { runError });
    await expect(readImport('putty', null, new ImportSession(), deps)).rejects.toMatchObject({ code: 'core.importUnreadable' });
    expect(removed).toEqual(made);
  });

  it('maps a failing temp folder to importUnreadable without running reg.exe', async () => {
    const { deps, runs } = fakeDeps();
    deps.fs.mkdtemp = async () => { throw Object.assign(new Error('EPERM'), { code: 'EPERM' }); };
    await expect(readImport('winscp', null, new ImportSession(), deps)).rejects.toMatchObject({ code: 'core.importUnreadable' });
    expect(runs).toHaveLength(0);
  });

  it('removes the temp folder even when the export is too large', async () => {
    const { deps, removed, made } = fakeDeps({}, { exported: utf16(PUTTY_TEXT), size: MAX_IMPORT_BYTES + 1 });
    await expect(readImport('putty', null, new ImportSession(), deps)).rejects.toMatchObject({ code: 'core.importTooLarge' });
    expect(removed).toEqual(made);
  });

  it.each([
    ['putty', 'SHELLHERD_PUTTY_REG_FILE', PUTTY_TEXT],
    ['winscp', 'SHELLHERD_WINSCP_REG_FILE', '[HKEY_CURRENT_USER\\Software\\Martin Prikryl\\WinSCP 2\\Sessions\\prod]\r\n"HostName"="files.example"\r\n'],
  ] as const)('reads the %s test file instead of reg.exe when the hook is set', async (source, hook, text) => {
    const file = 'C:\\fixtures\\export.reg';
    const { deps, runs, made } = fakeDeps({ [file]: utf16(text) }, { env: { [hook]: file } });
    const result = await readImport(source, null, new ImportSession(), deps);
    expect(runs).toHaveLength(0);
    expect(made).toHaveLength(0);
    expect(result).toMatchObject({ canceled: false, preview: { source, candidates: [{}] } });
    expect('preview' in result && result.preview.file).toBeUndefined();
  });

  it('exports the WinSCP sessions key', async () => {
    const { deps, runs, made } = fakeDeps({}, { exported: utf16('') });
    await readImport('winscp', null, new ImportSession(), deps);
    expect(runs[0].args).toEqual(['export', WINSCP_KEY, join(made[0], 'export.reg'), '/y']);
  });
});

const SECRETS = { params: { legacy: true, engine: 'AES', mode: 'CBC', iterations: 1000 }, blobs: new Map([['a', 'blob']]) };
const MR_FILE = 'C:\confCons.xml';
const mrDeps = (parse: ImportDeps['parse']) => {
  const { deps } = fakeDeps({ [MR_FILE]: Buffer.from('<x/>') });
  deps.showOpen = async () => ({ canceled: false, filePaths: [MR_FILE] });
  deps.parse = parse;
  return deps;
};
const needPw = () => { throw new AppError('core.importMasterPassword'); };

describe('mRemoteNG session', () => {
  it('parses with the default password, keeps secrets and builds the preview explicitly', async () => {
    const session = new ImportSession();
    const calls: (string | undefined)[] = [];
    const deps = mrDeps(async (_s, _t, _h, pw) => { calls.push(pw); return { preview: { candidates: [], skipped: [] }, secrets: SECRETS }; });
    const result = await readImport('mremoteng', null, session, deps);
    expect(calls).toEqual([MREMOTENG_DEFAULT_PASSWORD]);
    expect(result).toEqual({ canceled: false, preview: { source: 'mremoteng', file: MR_FILE, candidates: [], skipped: [] } });
    expect('secrets' in (result as { preview: object }).preview).toBe(false);
    expect(session.pending()).toBeUndefined();
    await expect(session.takePasswords(['a'], () => ({ decryptAsync: async () => 'pw' }) as never)).resolves.toMatchObject({ failed: 0 });
  });

  it('asks for the password and keeps the text pending', async () => {
    const session = new ImportSession();
    const result = await readImport('mremoteng', null, session, mrDeps(async () => needPw()));
    expect(result).toEqual({ canceled: false, passwordRequired: true, file: MR_FILE });
    expect(session.pending()).toMatchObject({ file: MR_FILE, text: '<x/>' });
  });

  it('returns canceled when the slot was cleared while the file dialog was open', async () => {
    const session = new ImportSession();
    const parse = vi.fn();
    const deps = mrDeps(parse);
    const showOpen = deps.showOpen;
    deps.showOpen = async (...args) => { session.clear(); return showOpen(...args); };
    await expect(readImport('mremoteng', null, session, deps)).resolves.toEqual({ canceled: true });
    expect(session.pending()).toBeUndefined();
    expect(parse).not.toHaveBeenCalled();
  });

  it('returns canceled when the slot was cleared during the parse', async () => {
    const session = new ImportSession();
    const deps = mrDeps(async () => { session.clear(); return needPw(); });
    await expect(readImport('mremoteng', null, session, deps)).resolves.toEqual({ canceled: true });
    const deps2 = mrDeps(async () => { session.clear(); return { preview: { candidates: [], skipped: [] }, secrets: SECRETS }; });
    await expect(readImport('mremoteng', null, session, deps2)).resolves.toEqual({ canceled: true });
    expect(session.pending()).toBeUndefined();
  });

  it('clears the slot on other errors and rethrows', async () => {
    const session = new ImportSession();
    const deps = mrDeps(async () => { throw new AppError('core.importUnreadable'); });
    await expect(readImport('mremoteng', null, session, deps)).rejects.toMatchObject({ code: 'core.importUnreadable' });
    expect(session.pending()).toBeUndefined();
  });

  it('clears the slot at the start of every read, also for other sources', async () => {
    const session = new ImportSession();
    session.begin('f', 't');
    const { deps } = fakeDeps();
    await readImport('openssh', null, session, deps);
    expect(session.pending()).toBeUndefined();
  });

  it('unlock without pending text is invalidRequest', async () => {
    await expect(unlockImport(new ImportSession(), 'pw', fakeDeps().deps)).rejects.toMatchObject({ code: 'core.invalidRequest' });
  });

  it('unlock with a wrong password keeps the slot pending', async () => {
    const session = new ImportSession();
    const gen = session.begin(MR_FILE, '<x/>');
    await expect(unlockImport(session, 'bad', mrDeps(async () => needPw()))).rejects.toMatchObject({ code: 'core.importMasterPassword' });
    expect(session.pending()).toMatchObject({ generation: gen });
  });

  it('unlock with the right password parses with it and keeps the secrets', async () => {
    const session = new ImportSession();
    session.begin(MR_FILE, '<x/>');
    const calls: (string | undefined)[] = [];
    const deps = mrDeps(async (_s, _t, _h, pw) => { calls.push(pw); return { preview: { candidates: [], skipped: [] }, secrets: SECRETS }; });
    const result = await unlockImport(session, 'right', deps);
    expect(calls).toEqual(['right']);
    expect(result).toEqual({ canceled: false, preview: { source: 'mremoteng', file: MR_FILE, candidates: [], skipped: [] } });
    expect(session.pending()).toBeUndefined();
  });

  it('unlock clears on other errors and returns canceled when stale', async () => {
    const session = new ImportSession();
    session.begin(MR_FILE, '<x/>');
    await expect(unlockImport(session, 'p', mrDeps(async () => { throw new AppError('core.importUnreadable'); }))).rejects.toMatchObject({ code: 'core.importUnreadable' });
    expect(session.pending()).toBeUndefined();
    session.begin(MR_FILE, '<x/>');
    const deps = mrDeps(async () => { session.clear(); return { preview: { candidates: [], skipped: [] }, secrets: SECRETS }; });
    await expect(unlockImport(session, 'p', deps)).resolves.toEqual({ canceled: true });
  });
});

describe('localTestUrl', () => {
  it('accepts a plain http URL on 127.0.0.1', () => {
    expect(localTestUrl('http://127.0.0.1:9335/x')).toBe('http://127.0.0.1:9335/x');
  });

  it.each([
    ['userinfo that points elsewhere', 'http://127.0.0.1:@evil.example/x'],
    ['https', 'https://127.0.0.1/x'],
    ['localhost', 'http://localhost:1/x'],
    ['not a URL', 'not a url'],
    ['credentials', 'http://user:pw@127.0.0.1:9335/x'],
    ['undefined', undefined],
  ])('rejects %s', (_case, value) => {
    expect(localTestUrl(value)).toBeUndefined();
  });
});

/** Fake worker: the test emits the events; posted messages are logged. */
class FakeWorker implements WorkerLike {
  readonly listeners = new Map<string, (value: unknown) => void>();
  readonly posted: unknown[] = [];
  terminated = 0;
  postMessage(value: unknown) { this.posted.push(value); }
  on(event: string, listener: (value: unknown) => void) { this.listeners.set(event, listener); return this; }
  terminate() { this.terminated++; return Promise.resolve(1); }
  emit(event: string, value?: unknown) { this.listeners.get(event)?.(value); }
}

describe('parseInWorker', () => {
  const preview = { candidates: [], skipped: [] };
  const paths: string[] = [];
  let worker: FakeWorker;
  const createWorker = (path: string): WorkerLike => { paths.push(path); return worker; };
  const run = () => parseInWorker('putty', 'text', HOME, { path: 'worker.js', createWorker });

  beforeEach(() => {
    worker = new FakeWorker();
    paths.length = 0;
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('posts the request to the given worker path and resolves with the reply', async () => {
    const result = run();
    expect(paths).toEqual(['worker.js']);
    expect(worker.posted).toEqual([{ source: 'putty', text: 'text', home: HOME }]);
    worker.emit('message', { ok: true, preview });
    await expect(result).resolves.toEqual({ preview });
    expect(worker.terminated).toBe(1);
  });

  it('rejects with the coded error of an error reply and terminates the worker', async () => {
    const result = run();
    worker.emit('message', { ok: false, error: { code: 'core.importUnreadable' } });
    const error = await result.catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AppError);
    expect(error).toMatchObject({ code: 'core.importUnreadable' });
    expect(worker.terminated).toBe(1);
  });

  it('terminates the worker and rejects with importTooComplex on timeout', async () => {
    vi.useFakeTimers();
    const result = run();
    const check = expect(result).rejects.toMatchObject({ code: 'core.importTooComplex' });
    await vi.advanceTimersByTimeAsync(PARSE_TIMEOUT_MS);
    await check;
    expect(worker.terminated).toBe(1);
  });

  it('rejects with importTooComplex when the worker exits without a reply', async () => {
    const result = run();
    worker.emit('exit', 1);
    await expect(result).rejects.toMatchObject({ code: 'core.importTooComplex' });
    expect(worker.terminated).toBe(1);
  });

  it('rejects with importTooComplex when the worker errors without a reply', async () => {
    const result = run();
    worker.emit('error', new Error('heap out of memory'));
    await expect(result).rejects.toMatchObject({ code: 'core.importTooComplex' });
  });

  it('settles only once: a late exit or timeout after the reply changes nothing', async () => {
    vi.useFakeTimers();
    const result = run();
    worker.emit('message', { ok: true, preview });
    worker.emit('exit', 0);
    await vi.advanceTimersByTimeAsync(PARSE_TIMEOUT_MS);
    await expect(result).resolves.toEqual({ preview });
    expect(worker.terminated).toBe(1);
  });

  it('posts masterPassword only when given and returns secrets of the reply', async () => {
    const result = parseInWorker('mremoteng', 'text', HOME, { path: 'w.js', createWorker, masterPassword: 'pw' });
    expect(worker.posted).toEqual([{ source: 'mremoteng', text: 'text', home: HOME, masterPassword: 'pw' }]);
    worker.emit('message', { ok: true, preview, secrets: SECRETS });
    await expect(result).resolves.toEqual({ preview, secrets: SECRETS });
  });

  it('maps a worker that cannot be created to importUnreadable', async () => {
    const result = parseInWorker('putty', 'text', HOME, { createWorker: () => { throw new Error('bad path'); } });
    await expect(result).rejects.toMatchObject({ code: 'core.importUnreadable' });
  });
});

it('refuses Windows registry import before spawning or reading files when unavailable', async () => {
  const { deps, runs, made } = fakeDeps();
  deps.registryImport = false;
  await expect(readImport('putty', null, new ImportSession(), deps)).rejects.toMatchObject({ code: 'core.importWindowsOnly' });
  expect(runs).toEqual([]);
  expect(made).toEqual([]);
});
