import type { Client, ClientChannel } from 'ssh2';

/**
 * Fixed side-channel command (no interpolation, one line so csh/tcsh accept it). Run WITHOUT a pty: with one, the exec
 * wrapper shell would be a session leader with the same SSH_CONNECTION and report itself.
 * It finds the interactive shell of this SSH connection (same SSH_CONNECTION, session leader with a tty) and prints the
 * cwd of its foreground process group, else of the shell.
 */
export const SHELL_CWD_SCRIPT = 'sh -c \'c=$SSH_CONNECTION; [ -n "$c" ] || exit 3; for p in /proc/[0-9]*; do pid=${p#/proc/}; [ "$pid" = "$$" ] && continue; [ -r "$p/environ" ] || continue; tr "\\0" "\\n" < "$p/environ" 2>/dev/null | grep -qxF "SSH_CONNECTION=$c" || continue; set -- $(sed "s/^.*) //" "$p/stat" 2>/dev/null); [ "$5" != 0 ] && [ "$4" = "$pid" ] || continue; d=$(readlink "/proc/$6/cwd" 2>/dev/null) || d=$(readlink "$p/cwd" 2>/dev/null) || continue; printf "%s\\n" "$d"; exit 0; done; exit 4\'';
/** Bytes of stdout accepted before the lookup is abandoned. */
export const SHELL_CWD_OUTPUT_LIMIT = 4096;

/** One absolute path followed by exactly one '\n', else null. */
export function parseShellCwd(text: string): string | null {
  if (!/^\/[^\n]*\n$/.test(text)) return null;
  const path = text.slice(0, -1);
  if (path.length > 4096 || /[\x00-\x1f\x7f-\x9f]/.test(path) || path.endsWith(' (deleted)')) return null;
  return path;
}

/** Working directory of the interactive shell behind this connection. Never rejects; null when it cannot be determined. */
export function shellCwd(client: Pick<Client, 'exec'>, allowed: () => boolean,
  register: (cancel: () => void) => () => void, timeoutMs = 3000): Promise<string | null> {
  return new Promise(resolve => {
    let channel: ClientChannel | undefined;
    let settled = false;
    let unregister = (): void => {};
    const abandon = (): void => { try { channel?.signal('TERM'); channel?.close(); } catch { /* already closed */ } };
    const finish = (result: string | null): void => {
      if (settled) return;
      settled = true; clearTimeout(timer); unregister();
      if (result === null) abandon();
      resolve(result !== null && allowed() ? result : null);
    };
    const timer = setTimeout(() => finish(null), timeoutMs);
    unregister = register(() => finish(null));
    if (!allowed()) { finish(null); return; }
    try {
      client.exec(SHELL_CWD_SCRIPT, (error, stream) => {
        if (settled) { try { stream?.signal('TERM'); stream?.close(); } catch { /* disconnected */ } return; }
        if (error || !stream) { finish(null); return; }
        channel = stream;
        const chunks: Buffer[] = [];
        let bytes = 0, exitCode: number | undefined;
        stream.on('data', (chunk: Buffer) => {
          bytes += chunk.length;
          if (bytes > SHELL_CWD_OUTPUT_LIMIT) { finish(null); return; }
          chunks.push(chunk);
        });
        stream.stderr.on('data', () => {});
        stream.on('error', () => finish(null));
        stream.stderr.on('error', () => {});
        stream.on('exit', (code: number | null) => { exitCode = code ?? undefined; });
        stream.on('close', () => {
          if (exitCode !== 0) { finish(null); return; }
          try { finish(parseShellCwd(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)))); } catch { finish(null); }
        });
      });
    } catch { finish(null); }
  });
}
