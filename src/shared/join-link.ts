import { FINGERPRINT_RE } from './sync-lab';
import { normalizeRecoveryCode } from './recovery-code';
import { normalizeSyncServerUrl } from './sync-server-url.mjs';

/** Team invitation link `shellherd://join?server=…&code=…[&cert=…]`; a partial format, never sent as an HTTP URL (SEC-08). */
export interface JoinLink { server: string; code: string; fingerprint?: string }

const MAX_LENGTH = 2048;

export function parseJoinLink(text: string): JoinLink | null {
  if (typeof text !== 'string') return null;
  const trimmed = text.trim();
  if (trimmed.length === 0 || trimmed.length > MAX_LENGTH) return null;
  let url: URL;
  try { url = new URL(trimmed); } catch { return null; }
  if (url.protocol !== 'shellherd:' || url.host !== 'join' || (url.pathname !== '' && url.pathname !== '/')) return null;
  const keys = [...url.searchParams.keys()];
  if (new Set(keys).size !== keys.length) return null;
  const allowed = keys.slice().sort().join(',');
  if (allowed !== 'code,server' && allowed !== 'cert,code,server') return null;
  const server = url.searchParams.get('server')!;
  if (normalizeSyncServerUrl(`${server}/`, { loopback: true, private: true }) !== `${server}/`) return null;
  const code = normalizeRecoveryCode(url.searchParams.get('code')!);
  if (code === null) return null;
  const cert = url.searchParams.get('cert');
  if (cert === null) return { server, code };
  const upper = cert.toUpperCase();
  const fingerprint = /^[0-9A-F]{64}$/.test(upper) ? upper.match(/.{2}/g)!.join(':') : upper;
  if (!FINGERPRINT_RE.test(fingerprint)) return null;
  return { server, code, fingerprint };
}

export function formatJoinLink(link: JoinLink): string {
  const params = new URLSearchParams({ server: link.server, code: link.code });
  if (link.fingerprint) params.set('cert', link.fingerprint.replace(/:/g, ''));
  return `shellherd://join?${params}`;
}
