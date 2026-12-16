// Storage login only. Never use this password as a Vault encryption key.
import { randomBytes, scrypt, createHash } from 'node:crypto';
import { promisify } from 'node:util';
import { DEFAULT_LIMITS } from './rate-limit.mjs';
import { memoryRegistry } from './user-registry.mjs';
const derive = promisify(scrypt);
const parameters = { N: 131072, r: 8, p: 1, maxmem: 192 * 1024 * 1024 };
const validUser = name => typeof name === 'string' && /^[a-zA-Z0-9_.-]{1,64}$/.test(name);
const check = (ok, status = 400, retryAfter) => { if (!ok) { const error = Error('Account request rejected'); error.status = status; if (retryAfter !== undefined) error.retryAfter = retryAfter; throw error; } };
export const CUSTOM_PASSWORD_MIN = 20;
export const INITIAL_PASSWORD_FILE = 'initial-password.txt';
export async function createAccount(username, password) {
  check(validUser(username) && typeof password === 'string' && password.length >= 12 && password.length <= 1024);
  const salt = randomBytes(16); const hash = await derive(password, salt, 32, parameters);
  try { return { username, algorithm: 'scrypt-v1', salt: salt.toString('base64'), hash: hash.toString('base64') }; }
  finally { hash.fill(0); }
}

const PER_DEVICE = 4; const PER_USER = 16; const TOTAL = 512; const LIFETIME = 900_000; const MAX_LIFETIME = 43_200_000;
const FAILURE_MEMORY = 900_000; const SESSION_FREE = 10;
/**
 * Device sessions of all users plus the failure budget of session and enrollment-secret proofs.
 * `isActive(username, deviceId)` is asked on every authorization, so a disabled user or a revoked device loses its sessions at once.
 */
export function createSessions({ clock = Date.now, limits = DEFAULT_LIMITS, isActive: active } = {}) {
  const sessions = new Map(); // digest -> { created, expiresAt, username, device }
  // Session and revocation proofs fail on their own budget: they must not feed the password backoff or the global password failure budget.
  const sessionFailures = new Map();
  const sessionRecord = source => { const now = clock(); const r = sessionFailures.get(source); if (r && (now < r.last || now - r.last >= FAILURE_MEMORY)) sessionFailures.delete(source); return sessionFailures.get(source); };
  const digest = token => createHash('sha256').update(token).digest('hex');
  const expire = () => { const now = clock(); for (const [key, session] of sessions) if (now < session.created || now >= session.expiresAt) sessions.delete(key); };
  const live = session => typeof active === 'function' && active(session.username, session.device);
  const api = {
    isActive(key) { expire(); const session = sessions.get(key); return Boolean(session) && live(session); },
    userOf(key) { return sessions.get(key)?.username; },
    deviceOf(key) { return sessions.get(key)?.device; },
    hasSession(username, deviceId) { expire(); for (const session of sessions.values()) if (session.username === username && session.device === deviceId) return true; return false; },
    dropDevice(username, deviceId) { for (const [key, session] of sessions) if (session.username === username && session.device === deviceId) sessions.delete(key); },
    dropUser(username) { for (const [key, session] of sessions) if (session.username === username) sessions.delete(key); },
    /** Throws 429 while the source is backing off after repeated failed session attempts. */
    sessionGate(source) {
      const r = sessionRecord(source); if (!r || r.f < SESSION_FREE) return;
      const until = r.last + Math.min(60, 2 ** (r.f - SESSION_FREE)) * 1000; const now = clock();
      check(now >= until, 429, Math.max(1, Math.ceil((until - now) / 1000)));
    },
    failSession(source) {
      const now = clock(); const r = sessionRecord(source) ?? { f: 0, last: now }; sessionFailures.delete(source);
      r.f++; r.last = now; sessionFailures.set(source, r); if (sessionFailures.size > limits.maxKeys) sessionFailures.delete(sessionFailures.keys().next().value);
    },
    clearSession(source) { sessionFailures.delete(source); },
    openSession(username, deviceId) {
      check(typeof active === 'function', 500); expire();
      const own = [...sessions].filter(([, session]) => session.username === username && session.device === deviceId);
      if (own.length >= PER_DEVICE) sessions.delete(own.sort((a, b) => a[1].created - b[1].created)[0][0]);
      check([...sessions.values()].filter(session => session.username === username).length < PER_USER, 429);
      check(sessions.size < TOTAL, 429);
      const token = randomBytes(32).toString('hex'); const created = clock(); const expiresAt = created + LIFETIME;
      sessions.set(digest(token), { created, expiresAt, username, device: deviceId }); return { token, expiresAt };
    },
    authorize(header) {
      check(typeof active === 'function', 500); expire(); check(typeof header === 'string' && /^Bearer [a-f0-9]{64}$/.test(header), 401);
      const key = digest(header.slice(7)); const session = sessions.get(key); check(session, 401);
      if (!live(session)) { sessions.delete(key); check(false, 401); }
      return key;
    },
    refresh(header) { const key = api.authorize(header); const session = sessions.get(key); session.expiresAt = Math.min(clock() + LIFETIME, session.created + MAX_LIFETIME); return { expiresAt: session.expiresAt }; },
    logout(header) { const key = api.authorize(header); sessions.delete(key); return { signedOut: true }; },
  };
  return api;
}

/**
 * Compatibility shell for the single-account server: a read-only `memoryRegistry` with one admin plus the session table.
 * The old single-user call shapes stay (`openSession(deviceId)`, `verifyPassword(...) === true`).
 */
export function accountAuth(account, clock = Date.now, limits = DEFAULT_LIMITS, roster = null) {
  check(account && Object.keys(account).sort().join(',') === 'algorithm,hash,salt,username' && validUser(account.username) && account.algorithm === 'scrypt-v1');
  const registry = memoryRegistry({ account, namespace: 'compat', serverId: '0'.repeat(64), clock, limits });
  const sessions = createSessions({ clock, limits, isActive: roster === null ? undefined : (_username, deviceId) => roster.isActive(deviceId) });
  const name = account.username;
  return {
    registry,
    isActive: key => sessions.isActive(key),
    deviceOf: key => sessions.deviceOf(key),
    hasSession: deviceId => sessions.hasSession(name, deviceId),
    dropDevice: deviceId => sessions.dropDevice(name, deviceId),
    openSession: deviceId => sessions.openSession(name, deviceId),
    authorize: header => sessions.authorize(header),
    refresh: header => sessions.refresh(header),
    logout: header => sessions.logout(header),
    sessionGate: source => sessions.sessionGate(source),
    failSession: source => sessions.failSession(source),
    clearSession: source => sessions.clearSession(source),
    /** Counts a malformed attempt on the source (backoff) without a password check. */
    fail(source) { return registry.verifyPassword(null, source).catch(() => {}); },
    async verifyPassword(body, source = 'local') { await registry.verifyPassword(body, source); return true; },
  };
}
