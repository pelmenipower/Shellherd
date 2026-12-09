import { generateKeyPairSync } from 'node:crypto';
import { Server } from 'ssh2';
import type { Connection, ServerChannel } from 'ssh2';
import type { AddressInfo } from 'node:net';
import { expect, it } from 'vitest';
import { SshSessionManager } from './session';
import { SHELL_CWD_SCRIPT } from './shell-cwd';
import type { SshEvent } from '../../shared/ssh';
import type { SshConnectionNode } from '../../shared/vault/types';

const wait = async (predicate: () => boolean) => { const start = Date.now(); while (!predicate()) { if (Date.now() - start > 4000) throw new Error('test timeout'); await new Promise(resolve => setTimeout(resolve, 10)); } };

it('looks up the cwd on an independent exec channel without a pty and without touching the terminal', async () => {
  const peers: Connection[] = [];
  const execs: { command: string; ptyBefore: boolean }[] = [], input: string[] = [];
  let terminal: ServerChannel | undefined;
  const key = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs1', format: 'pem' });
  const server = new Server({ hostKeys: [key] }, peer => {
    peers.push(peer); peer.on('error', () => {});
    peer.on('authentication', context => context.method === 'password' && context.password === 'synthetic' ? context.accept() : context.reject());
    peer.on('ready', () => peer.on('session', accept => {
      const session = accept();
      let pty = false;
      session.on('pty', accept => { pty = true; accept(); });
      session.on('shell', accept => { terminal = accept(); terminal.on('error', () => {}); terminal.write('terminal-ready'); terminal.on('data', (data: Buffer) => input.push(data.toString())); });
      session.on('exec', (accept, _reject, info) => { execs.push({ command: info.command, ptyBefore: pty }); const stream = accept(); stream.on('error', () => {}); stream.write('/var/log/nginx\n'); stream.exit(0); stream.end(); });
    }));
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const node: SshConnectionNode = { id: 'ssh', type: 'connection', protocol: 'ssh', name: 'Synthetic', host: '127.0.0.1', port: (server.address() as AddressInfo).port, username: 'test', authentication: { method: 'password', password: 'synthetic' }, tags: [] };
  const events: SshEvent[] = [];
  const manager = new SshSessionManager({ getConnection: () => node, toolbarAllowed: () => true, verifyHost: async () => true,
    spawnShell: () => { throw new Error('no local shell'); }, emit: (owner, event) => { events.push(event); if (event.type === 'data') manager.acknowledge(owner, event.sessionId, event.sequence); } });
  try {
    const { sessionId } = manager.prepare(1, { connectionId: node.id, cols: 80, rows: 24 });
    await manager.connect(1, sessionId);
    await wait(() => !!terminal && events.some(event => event.type === 'status' && event.status === 'connected'));
    await expect(manager.cwd(2, sessionId)).rejects.toThrow();
    await expect(manager.cwd(1, sessionId)).resolves.toBe('/var/log/nginx');
    expect(peers).toHaveLength(1);
    expect(execs).toEqual([{ command: SHELL_CWD_SCRIPT, ptyBefore: false }]);
    expect(input).toEqual([]);
    const visible = Buffer.concat(events.filter(event => event.type === 'data').map(event => Buffer.from(event.data))).toString();
    expect(visible).not.toContain('/var/log/nginx'); expect(visible).not.toContain('SSH_CONNECTION');
    await manager.input(1, sessionId, 'echo still-interactive\r');
    await wait(() => input.length === 1);
  } finally {
    manager.closeAll(); peers.forEach(peer => peer.end());
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});
