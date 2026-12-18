import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { generateRemoteIdentity } from '../remote/identity';
const electron = vi.hoisted(() => ({ fromPartition: vi.fn() }));
vi.mock('electron', () => ({ session: { fromPartition: electron.fromPartition } }));
import { SYNC_PARTITION, createSyncTransport } from './transport';

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
const fakeSession = (handler: (url: string, init: RequestInit) => Response | Promise<Response>) => ({
  setCertificateVerifyProc: vi.fn(), closeAllConnections: vi.fn(async () => {}),
  fetch: vi.fn(async (url: string, init: RequestInit) => handler(url, init)),
});
const info = {
  serverUrl: 'https://sync.example.net/', serverId: 'a'.repeat(64), namespace: 'space', enrollmentAvailable: true, authentication: 'enrolled-device' as const,
  deviceSessions: true, rendezvous: false, rendezvousProof: false, rendezvousNoise: false, invites: true, objectEpochs: true, enrollment: 'password' as const,
};
const infoBody = { service: 'shellherd-sync-prototype', protocol: 1, serverId: info.serverId, namespace: 'space', maxObjectBytes: 1048576, origin: 'https://sync.example.net', deviceEnrollment: true,
  authentication: 'enrolled-device', deviceSessions: true, invites: true, objectEpochs: true };

let userData: string;
beforeEach(() => { vi.clearAllMocks(); userData = mkdtempSync(join(tmpdir(), 'sync-transport-')); return () => rmSync(userData, { recursive: true, force: true }); });

describe('createSyncTransport', () => {
  it('uses isolated non-persistent partitions per generation by default and installs the verify proc there', async () => {
    const first = fakeSession(() => json({})); const second = fakeSession(() => json({}));
    electron.fromPartition.mockReturnValueOnce(first).mockReturnValueOnce(second);
    const transport = createSyncTransport({ userData });
    expect(electron.fromPartition).toHaveBeenCalledWith('shellherd-sync-0', { cache: false });
    expect(SYNC_PARTITION).toBe('shellherd-sync');
    expect(first.setCertificateVerifyProc).toHaveBeenCalledTimes(1);
    await transport.trust.pin('sync.example.net', Array.from({ length: 32 }, () => 'AA').join(':'));
    expect(electron.fromPartition).toHaveBeenLastCalledWith('shellherd-sync-1', { cache: false });
    expect(second.setCertificateVerifyProc).toHaveBeenCalledTimes(1);
    for (const call of electron.fromPartition.mock.calls) expect(String(call[0]).startsWith('persist:')).toBe(false);
  });

  it('sends the server probe through the session fetch only (K12)', async () => {
    const global = vi.spyOn(globalThis, 'fetch');
    const ses = fakeSession(() => json(infoBody));
    const transport = createSyncTransport({ userData, sessionFor: () => ses as never });
    const result = await transport.probe.probeSyncServer('https://sync.example.net', { allowLoopbackHttp: true, allowPrivateHttp: false, signal: new AbortController().signal });
    expect(result.serverId).toBe(info.serverId);
    expect(ses.fetch).toHaveBeenCalledTimes(1);
    expect(ses.fetch.mock.calls[0][0]).toBe('https://sync.example.net/v1/info');
    expect(ses.fetch.mock.calls[0][1]).toMatchObject({ redirect: 'error', credentials: 'omit' });
    expect(global).not.toHaveBeenCalled();
    global.mockRestore();
  });

  it('cannot be talked out of the trusted fetch by the caller', async () => {
    const ses = fakeSession(() => json(infoBody)); const other = vi.fn();
    const transport = createSyncTransport({ userData, sessionFor: () => ses as never });
    await transport.probe.probeSyncServer('https://sync.example.net', { allowLoopbackHttp: true, allowPrivateHttp: false, signal: new AbortController().signal, fetch: other });
    expect(other).not.toHaveBeenCalled(); expect(ses.fetch).toHaveBeenCalledTimes(1);
  });

  it('sends every account request through the session fetch (K12)', async () => {
    const global = vi.spyOn(globalThis, 'fetch');
    const identity = generateRemoteIdentity();
    const ses = fakeSession(url => url.endsWith('/v1/challenge') ? json({ nonce: 'b'.repeat(64) }) : json({ token: 'c'.repeat(64), expiresAt: Date.now() + 1000, device: identity.id }));
    const transport = createSyncTransport({ userData, sessionFor: () => ses as never });
    const store = new transport.account.AccountStore(info, { signal: new AbortController().signal });
    await store.openSession(identity);
    expect(ses.fetch.mock.calls.map(call => call[0])).toEqual(['https://sync.example.net/v1/challenge', 'https://sync.example.net/v1/session']);
    expect(global).not.toHaveBeenCalled();
    global.mockRestore();
  });

  it('exposes the trust object bound to the same session', async () => {
    const ses = fakeSession(() => json({}));
    const transport = createSyncTransport({ userData, sessionFor: () => ses as never });
    expect(await transport.trust.beginAttempt()).toBeTypeOf('number');
    expect(ses.closeAllConnections).toHaveBeenCalledTimes(1);
  });
});

describe('boundedJson fetchImpl', () => {
  it('hands the injected fetch a string URL with redirect error and omitted credentials', async () => {
    const { boundedJson } = await import('../../../scripts/sync-prototype/http-common.mjs');
    const fetchImpl = vi.fn(async () => json({ ok: 1 }));
    const signal = new AbortController().signal;
    expect(await boundedJson(new URL('https://sync.example.net/v1/x'), { method: 'POST', body: '{}', signal }, 4096, 5000, fetchImpl as never)).toEqual({ ok: 1 });
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [unknown, Record<string, unknown>];
    expect(url).toBe('https://sync.example.net/v1/x');
    expect(init).toMatchObject({ method: 'POST', body: '{}', redirect: 'error', credentials: 'omit' });
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });
});

describe('client version through the transport', () => {
  it('passes clientVersion to every account request but never to the probe', async () => {
    const identity = generateRemoteIdentity();
    const ses = fakeSession(url => url.endsWith('/v1/info') ? json(infoBody) : url.endsWith('/v1/challenge') ? json({ nonce: 'b'.repeat(64) }) : json({ token: 'c'.repeat(64), expiresAt: Date.now() + 1000, device: identity.id }));
    const transport = createSyncTransport({ userData, sessionFor: () => ses as never });
    await transport.probe.probeSyncServer('https://sync.example.net', { allowLoopbackHttp: true, allowPrivateHttp: false, signal: new AbortController().signal });
    const store = new transport.account.AccountStore(info, { signal: new AbortController().signal, clientVersion: '0.46.0' });
    await store.openSession(identity);
    const headers = ses.fetch.mock.calls.map(call => (call[1].headers ?? {}) as Record<string, string>);
    expect(headers[0]['x-shellherd-client']).toBeUndefined();
    expect(headers.slice(1).map(h => h['x-shellherd-client'])).toEqual(['0.46.0', '0.46.0']);
  });
  it('sends no header without the option', async () => {
    const identity = generateRemoteIdentity();
    const ses = fakeSession(url => url.endsWith('/v1/challenge') ? json({ nonce: 'b'.repeat(64) }) : json({ token: 'c'.repeat(64), expiresAt: Date.now() + 1000, device: identity.id }));
    const transport = createSyncTransport({ userData, sessionFor: () => ses as never });
    await new transport.account.AccountStore(info, { signal: new AbortController().signal }).openSession(identity);
    for (const call of ses.fetch.mock.calls) expect(Object.keys((call[1].headers ?? {}) as object)).not.toContain('x-shellherd-client');
  });
});
