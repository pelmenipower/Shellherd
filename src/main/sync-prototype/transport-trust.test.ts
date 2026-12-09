import { describe, expect, it, vi } from 'vitest';
import { FINGERPRINT_RE } from '../../shared/sync-lab';
import { createTransportTrust, decideCertificate, fingerprintOf } from './transport-trust';
import type { SyncTrustStore } from './sync-trust-store';

// Public test certificate (no private key kept); expected value from `openssl x509 -fingerprint -sha256`.
const PEM = `-----BEGIN CERTIFICATE-----
MIIBijCCAS+gAwIBAgIUFh4PACZhInHvUgvHAKkJrlEIplowCgYIKoZIzj0EAwIw
GTEXMBUGA1UEAwwOc2hlbGxoZXJkLXRlc3QwIBcNMjYxMjA4MTAyOTA3WhgPMjEy
NjExMTQxMDI5MDdaMBkxFzAVBgNVBAMMDnNoZWxsaGVyZC10ZXN0MFkwEwYHKoZI
zj0CAQYIKoZIzj0DAQcDQgAEFKOBDwJobz4FXMShGPXMj+UkSLWW+8NR04kK09zC
UpTlkTOVymt5m0py8EgGb9UgY9iY5sqoCw5JVTjnWf6qo6NTMFEwHQYDVR0OBBYE
FHsSSKJ6wF8mNjIJFNP8PjFJa7nIMB8GA1UdIwQYMBaAFHsSSKJ6wF8mNjIJFNP8
PjFJa7nIMA8GA1UdEwEB/wQFMAMBAf8wCgYIKoZIzj0EAwIDSQAwRgIhALC9UXIL
fBJ34uSXP+eM7G9gxyr22c8UrHp3UJVjo9BvAiEAmzA0gYJFmHMiGRRLTJ0eBkcg
2mqkzFAMJX7g3LmeC9M=
-----END CERTIFICATE-----
`;
const FP = '57:A7:DF:FF:1D:8A:48:F0:CD:93:8F:13:A2:54:E4:5E:25:8B:EC:E3:08:6A:A4:26:82:E0:36:CE:52:43:2C:83';
const OTHER = Array.from({ length: 32 }, () => 'AA').join(':');

describe('fingerprintOf', () => {
  it('formats SHA-256 as uppercase colon hex (fingerprint256)', () => {
    expect(fingerprintOf(PEM)).toBe(FP);
    expect(FINGERPRINT_RE.test(fingerprintOf(PEM))).toBe(true);
  });
  it('throws on garbage', () => { expect(() => fingerprintOf('nope')).toThrow(); });
});

describe('decideCertificate', () => {
  it.each([
    ['OK and known root', { errorCode: 0, isIssuedByKnownRoot: true, fingerprint: FP }, undefined, 'accept'],
    ['OK and known root, unrelated pin', { errorCode: 0, isIssuedByKnownRoot: true, fingerprint: FP }, OTHER, 'accept'],
    ['OK but unknown root, no pin', { errorCode: 0, isIssuedByKnownRoot: false, fingerprint: FP }, undefined, 'reject'],
    ['error without pin', { errorCode: -202, isIssuedByKnownRoot: false, fingerprint: FP }, undefined, 'reject'],
    ['error with matching pin', { errorCode: -202, isIssuedByKnownRoot: false, fingerprint: FP }, FP, 'accept'],
    ['error with other pin', { errorCode: -202, isIssuedByKnownRoot: false, fingerprint: FP }, OTHER, 'reject'],
    ['unknown root with matching pin', { errorCode: 0, isIssuedByKnownRoot: false, fingerprint: FP }, FP, 'accept'],
  ] as const)('%s -> %s', (_name, input, pinned, expected) => {
    expect(decideCertificate(input, pinned)).toBe(expected);
  });
});

const setup = (pins: Record<string, string> = {}) => {
  const log: string[] = [];
  let proc: ((request: unknown, callback: (r: number) => void) => void) | undefined;
  const sessions: { setCertificateVerifyProc: ReturnType<typeof vi.fn>; closeAllConnections: ReturnType<typeof vi.fn>; fetch: ReturnType<typeof vi.fn> }[] = [];
  const sessionFor = vi.fn((generation: number) => {
    const s = {
      setCertificateVerifyProc: vi.fn((p: typeof proc) => { proc = p!; log.push(`proc${generation}`); }),
      closeAllConnections: vi.fn(async () => { log.push(`close${generation}`); }),
      fetch: vi.fn(async () => ({ ok: true })),
    };
    sessions.push(s); log.push(`session${generation}`); return s;
  });
  const store = { get: vi.fn((h: string) => pins[h.toLowerCase()]), set: vi.fn((h: string, f: string) => { pins[h] = f; log.push('store'); }) };
  let t = 1000;
  const trust = createTransportTrust({ sessionFor: sessionFor as never, store: store as unknown as SyncTrustStore, now: () => t });
  const verify = (request: Record<string, unknown>) => { let result: number | undefined; proc!(request, r => { result = r; }); return result; };
  const request = (over: Record<string, unknown> = {}) => ({ hostname: 'Sync.Example.net', certificate: { data: PEM, validExpiry: 4_000_000_000 }, isIssuedByKnownRoot: false, errorCode: -202, ...over });
  return { log, sessions, sessionFor, store, trust, verify, request, tick: (n: number) => { t += n; }, pins };
};

describe('createTransportTrust', () => {
  it('installs the proc on generation 0 and rejects an unknown certificate while recording it', () => {
    const { sessions, sessionFor, verify, request, trust } = setup();
    expect(sessionFor).toHaveBeenCalledWith(0);
    expect(sessions[0].setCertificateVerifyProc).toHaveBeenCalledTimes(1);
    expect(verify(request())).toBe(-2);
    expect(trust.rejectionSince('sync.example.net', 0)).toEqual({ hostname: 'sync.example.net', fingerprint: FP, validTo: 4_000_000_000_000, at: 1000 });
  });

  it('accepts a certificate pinned for the host and a public one without recording', () => {
    const { verify, request, trust } = setup({ 'sync.example.net': FP });
    expect(verify(request())).toBe(0);
    expect(verify(request({ hostname: 'pub.example', isIssuedByKnownRoot: true, errorCode: 0 }))).toBe(0);
    expect(trust.rejectionSince('sync.example.net', 0)).toBeUndefined();
  });

  it('rejects an unparsable certificate without recording', () => {
    const { verify, request, trust } = setup();
    expect(verify(request({ certificate: { data: 'garbage', validExpiry: 1 } }))).toBe(-2);
    expect(trust.rejectionSince('sync.example.net', 0)).toBeUndefined();
  });

  it('counts a rejection only from the start of the attempt on', async () => {
    const { verify, request, trust, tick } = setup();
    verify(request()); tick(10);
    const since = await trust.beginAttempt();
    expect(since).toBe(1010);
    expect(trust.rejectionSince('sync.example.net', since)).toBeUndefined();
    tick(5); verify(request());
    expect(trust.rejectionSince('sync.example.net', since)?.at).toBe(1015);
    expect(trust.rejectionSince('other.example', since)).toBeUndefined();
  });

  it('keeps at most 16 rejections', () => {
    const { verify, request, trust, tick } = setup();
    for (let i = 0; i < 17; i++) { tick(1); verify(request({ hostname: `h${i}.example` })); }
    expect(trust.rejectionSince('h0.example', 0)).toBeUndefined();
    expect(trust.rejectionSince('h16.example', 0)).toBeDefined();
  });

  it('(a) beginAttempt without a rejection stays on generation 0 and closes its connections', async () => {
    const { sessions, sessionFor, trust, request, verify } = setup({ 'sync.example.net': FP });
    verify(request());
    await trust.beginAttempt();
    expect(sessionFor).toHaveBeenCalledTimes(1);
    expect(sessions[0].closeAllConnections).toHaveBeenCalledTimes(1);
    await trust.fetch('https://x/', {} as never);
    expect(sessions[0].fetch).toHaveBeenCalledTimes(1);
  });

  it('(b) beginAttempt after a rejection rotates to generation 1 with the same proc', async () => {
    const { sessions, sessionFor, trust, verify, request } = setup();
    verify(request());
    await trust.beginAttempt();
    expect(sessionFor).toHaveBeenLastCalledWith(1);
    expect(sessions[1].setCertificateVerifyProc.mock.calls[0][0]).toBe(sessions[0].setCertificateVerifyProc.mock.calls[0][0]);
    expect(sessions[0].closeAllConnections).toHaveBeenCalledTimes(1);
    expect(sessions[1].closeAllConnections).not.toHaveBeenCalled();
    await trust.fetch('https://x/', {} as never);
    expect(sessions[1].fetch).toHaveBeenCalledTimes(1);
    expect(sessions[0].fetch).not.toHaveBeenCalled();
    // The rotation clears the dirty flag: the next attempt stays on generation 1.
    await trust.beginAttempt();
    expect(sessionFor).toHaveBeenCalledTimes(2);
  });

  it('(c) pin always rotates, after the file write', async () => {
    const { log, sessions, trust, store, verify, request } = setup();
    log.length = 0;
    await trust.pin('Sync.Example.net', FP);
    expect(store.set).toHaveBeenCalledWith('sync.example.net', FP, 1000);
    expect(log).toEqual(['store', 'session1', 'proc1', 'close0']);
    expect(sessions).toHaveLength(2);
    expect(trust.pinned('SYNC.example.net')).toBe(FP);
    expect(verify(request())).toBe(0);
  });

  it('(d) pin does not rotate when the store fails', async () => {
    const { log, trust, store } = setup();
    store.set.mockImplementation(() => { throw new Error('disk'); }); log.length = 0;
    await expect(trust.pin('a.example', FP)).rejects.toThrow('disk');
    expect(log).toEqual([]);
  });

  it('(e) an unparsable certificate makes the next attempt rotate', async () => {
    const { sessionFor, trust, verify, request } = setup();
    verify(request({ certificate: { data: 'garbage', validExpiry: 1 } }));
    await trust.beginAttempt();
    expect(sessionFor).toHaveBeenCalledTimes(2);
  });

  it('a failing close of the old session does not break the rotation', async () => {
    const { sessions, trust } = setup();
    sessions[0].closeAllConnections.mockRejectedValue(new Error('gone'));
    await expect(trust.pin('a.example', FP)).resolves.toBeUndefined();
  });

  it('fetch goes through the current session with the given init', async () => {
    const { sessions, trust } = setup();
    const init = { signal: new AbortController().signal, redirect: 'error', credentials: 'omit' } as const;
    await trust.fetch('https://x/', init);
    expect(sessions[0].fetch).toHaveBeenCalledWith('https://x/', init);
  });
});
