import { X509Certificate } from 'node:crypto';
import type { SyncFetch } from '../../../scripts/sync-prototype/http-common.mjs';
import type { SyncTrustStore } from './sync-trust-store';

export interface CertificateRejection { hostname: string; fingerprint: string; validTo: number; at: number }
export interface HostTrust {
  /** Re-installs the proc (flushes the network service's verifier cache), closes all connections, returns the attempt start. */
  beginAttempt(): Promise<number>;
  rejectionSince(hostname: string, since: number): CertificateRejection | undefined;
  pinned(hostname: string): string | undefined;
  /** Stores the pin, then flushes like beginAttempt. */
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

/** Verify proc only on the sync session; app.commandLine, certificate-error and rejectUnauthorized stay untouched. */
export function createTransportTrust(options: { session: Electron.Session; store: SyncTrustStore; now?: () => number }): TransportTrust {
  const { session, store } = options; const now = options.now ?? Date.now;
  const rejections = new Map<string, CertificateRejection>();
  const proc = (request: Electron.Request, callback: (verificationResult: number) => void): void => {
    const hostname = request.hostname.toLowerCase();
    let fingerprint: string;
    try { fingerprint = fingerprintOf(request.certificate.data); } catch { callback(-2); return; }
    if (decideCertificate({ errorCode: request.errorCode, isIssuedByKnownRoot: request.isIssuedByKnownRoot, fingerprint }, store.get(hostname)) === 'accept') { callback(0); return; }
    rejections.delete(hostname);
    rejections.set(hostname, { hostname, fingerprint, validTo: request.certificate.validExpiry * 1000, at: now() });
    if (rejections.size > MAX_REJECTIONS) rejections.delete(rejections.keys().next().value!);
    callback(-2);
  };
  // The network service caches the result per certificate: setting the proc again clears it, and open connections must not survive a pin change.
  const flush = async (): Promise<void> => { session.setCertificateVerifyProc(proc); await session.closeAllConnections(); };
  session.setCertificateVerifyProc(proc);
  return {
    async beginAttempt() { await flush(); return now(); },
    rejectionSince(hostname, since) { const found = rejections.get(hostname.toLowerCase()); return found && found.at >= since ? found : undefined; },
    pinned: hostname => store.get(hostname),
    async pin(hostname, fingerprint) { store.set(hostname.toLowerCase(), fingerprint, now()); rejections.delete(hostname.toLowerCase()); await flush(); },
    fetch: (url, init) => session.fetch(url, init) as ReturnType<SyncFetch>,
  };
}
