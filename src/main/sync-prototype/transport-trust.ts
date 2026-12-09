import { X509Certificate } from 'node:crypto';
import type { SyncFetch } from '../../../scripts/sync-prototype/http-common.mjs';
import type { SyncTrustStore } from './sync-trust-store';

export interface CertificateRejection { hostname: string; fingerprint: string; validTo: number; at: number }
export interface HostTrust {
  /** Moves to a fresh session after a rejection (else closes connections), returns the attempt start. */
  beginAttempt(): Promise<number>;
  rejectionSince(hostname: string, since: number): CertificateRejection | undefined;
  pinned(hostname: string): string | undefined;
  /** Stores the pin, then always moves to a fresh session. */
  pin(hostname: string, fingerprint: string): Promise<void>;
}
export interface TransportTrust extends HostTrust { fetch: SyncFetch }

const MAX_REJECTIONS = 16;

/** Uppercase hex with colons, same format as the installer prints (never Electron's `sha256/<base64>`). */
export function fingerprintOf(pem: string): string { return new X509Certificate(pem).fingerprint256; }

/** Pure decision: public trust, or an exact match with the pin of the host. */
export function decideCertificate(input: { errorCode: number; isIssuedByKnownRoot: boolean; fingerprint: string }, pinned: string | undefined): 'accept' | 'reject' {
  if (input.errorCode === 0 && input.isIssuedByKnownRoot) return 'accept';
  return pinned !== undefined && pinned === input.fingerprint ? 'accept' : 'reject';
}

/**
 * Verify proc only on the sync sessions; app.commandLine, certificate-error and rejectUnauthorized stay untouched.
 * The network service caches the proc result per certificate and never asks again; a rejection or a pin change
 * therefore moves to a fresh in-memory partition (R-SB-13).
 */
export function createTransportTrust(options: {
  /** Returns a fresh, non-persistent session per generation; never the default session. */
  sessionFor: (generation: number) => Electron.Session;
  store: SyncTrustStore; now?: () => number;
}): TransportTrust {
  const { store } = options; const now = options.now ?? Date.now;
  const rejections = new Map<string, CertificateRejection>();
  let dirty = false;
  const proc = (request: Electron.Request, callback: (verificationResult: number) => void): void => {
    const hostname = request.hostname.toLowerCase();
    let fingerprint: string;
    try { fingerprint = fingerprintOf(request.certificate.data); } catch { dirty = true; callback(-2); return; }
    if (decideCertificate({ errorCode: request.errorCode, isIssuedByKnownRoot: request.isIssuedByKnownRoot, fingerprint }, store.get(hostname)) === 'accept') { callback(0); return; }
    dirty = true;
    rejections.delete(hostname);
    rejections.set(hostname, { hostname, fingerprint, validTo: request.certificate.validExpiry * 1000, at: now() });
    if (rejections.size > MAX_REJECTIONS) rejections.delete(rejections.keys().next().value!);
    callback(-2);
  };
  let generation = 0;
  let current = options.sessionFor(0);
  current.setCertificateVerifyProc(proc);
  // Old connections must not survive a pin change; the old session keeps its proc and is never fetched from again.
  const rotate = async (): Promise<void> => {
    const old = current; generation += 1; current = options.sessionFor(generation); current.setCertificateVerifyProc(proc); dirty = false;
    await old.closeAllConnections().catch(() => {});
  };
  return {
    async beginAttempt() { if (dirty) await rotate(); else await current.closeAllConnections(); return now(); },
    rejectionSince(hostname, since) { const found = rejections.get(hostname.toLowerCase()); return found && found.at >= since ? found : undefined; },
    pinned: hostname => store.get(hostname),
    async pin(hostname, fingerprint) { store.set(hostname.toLowerCase(), fingerprint, now()); rejections.delete(hostname.toLowerCase()); await rotate(); },
    fetch: (url, init) => current.fetch(url, init) as ReturnType<SyncFetch>,
  };
}
