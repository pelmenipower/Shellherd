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
  const session = {
    setCertificateVerifyProc: vi.fn((p: typeof proc) => { proc = p!; log.push('proc'); }),
    closeAllConnections: vi.fn(async () => { log.push('close'); }),
    fetch: vi.fn(async () => ({ ok: true })),
  };
  const store = { get: vi.fn((h: string) => pins[h.toLowerCase()]), set: vi.fn((h: string, f: string) => { pins[h] = f; log.push('store'); }) };
  let t = 1000;
  const trust = createTransportTrust({ session: session as never, store: store as unknown as SyncTrustStore, now: () => t });
  const verify = (request: Record<string, unknown>) => { let result: number | undefined; proc!(request, r => { result = r; }); return result; };
  const request = (over: Record<string, unknown> = {}) => ({ hostname: 'Sync.Example.net', certificate: { data: PEM, validExpiry: 4_000_000_000 }, isIssuedByKnownRoot: false, errorCode: -202, ...over });
  return { log, session, store, trust, verify, request, tick: (n: number) => { t += n; }, pins };
};

describe('createTransportTrust', () => {
  it('installs the proc at creation and rejects an unknown certificate while recording it', () => {
    const { session, verify, request, trust } = setup();
    expect(session.setCertificateVerifyProc).toHaveBeenCalledTimes(1);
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

  it('beginAttempt re-installs the same proc, then closes all connections', async () => {
    const { session, log, trust } = setup();
    log.length = 0;
    await trust.beginAttempt();
    expect(log).toEqual(['proc', 'close']);
    expect(session.setCertificateVerifyProc.mock.calls[1][0]).toBe(session.setCertificateVerifyProc.mock.calls[0][0]);
  });

  it('pin writes the file first, then flushes the verifier cache', async () => {
    const { log, trust, store, verify, request } = setup();
    verify(request()); log.length = 0;
    await trust.pin('Sync.Example.net', FP);
    expect(store.set).toHaveBeenCalledWith('sync.example.net', FP, 1000);
    expect(log).toEqual(['store', 'proc', 'close']);
    expect(trust.pinned('SYNC.example.net')).toBe(FP);
    expect(verify(request())).toBe(0);
  });

  it('pin does not flush when the store fails', async () => {
    const { log, trust, store } = setup();
    store.set.mockImplementation(() => { throw new Error('disk'); }); log.length = 0;
    await expect(trust.pin('a.example', FP)).rejects.toThrow('disk');
    expect(log).toEqual([]);
  });

  it('fetch goes through the session', async () => {
    const { session, trust } = setup();
    const init = { signal: new AbortController().signal, redirect: 'error', credentials: 'omit' } as const;
    await trust.fetch('https://x/', init);
    expect(session.fetch).toHaveBeenCalledWith('https://x/', init);
  });
});
