// Multi-user registry of the standalone server: accounts, roles, setup code and team links.
// The logic runs on a persistence backend (`persist`), so it is testable in RAM; users.json is the commit point.
import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { constants } from 'node:fs';
import { open, rename, unlink } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';
const FORMAT = 'shellherd-users'; const VERSION = 1; const MAX_BYTES = 262144;
const MAX_USERS = 100; const MAX_LINKS = 32; const MAX_OPEN_LINKS = 8; const MAX_JOINED = 100;
const SETUP_TTL = 24 * 3600_000; const DAY = 86_400_000; const LINK_KEEP = 30 * DAY;
const WINDOW_MS = 600_000; const FAILURE_MEMORY = 900_000;
const SCRYPT = { N: 131072, r: 8, p: 1, maxmem: 192 * 1024 * 1024 };
export const DEFAULT_REGISTRY_LIMITS = Object.freeze({ passwordFailuresPerUser: 10, passwordFailuresGlobal: 60, maxKeys: 4096 });
// New names must not start with "." (".." would escape a path); migrated names keep the old rule.
const NEW_NAME = /^[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,63}$/; const OLD_NAME = /^[a-zA-Z0-9_.-]{1,64}$/;
const hex16 = /^[a-f0-9]{16}$/; const hex32 = /^[a-f0-9]{32}$/; const hex64 = /^[a-f0-9]{64}$/;
const asciiNamespace = /^[a-zA-Z0-9_-]{1,100}$/;
const safe = v => Number.isSafeInteger(v) && v >= 0;
const sha = text => createHash('sha256').update(text, 'utf8').digest('hex');
const derivePassword = promisify(scrypt);
const check = (ok, status = 400, retryAfter) => { if (!ok) { const error = Error('User request rejected'); error.status = status; if (retryAfter !== undefined) error.retryAfter = retryAfter; throw error; } };
function bytes(value, length, status = 500) {
  check(typeof value === 'string' && value.length <= 256, status); const b = Buffer.from(value, 'base64');
  check(b.length === length && b.toString('base64') === value, status); return b;
}
const accountOf = a => ({ algorithm: a.algorithm, salt: a.salt, hash: a.hash });
function checkAccount(a, status = 400) {
  check(a && typeof a === 'object' && Object.keys(a).join(',') === 'algorithm,salt,hash' && a.algorithm === 'scrypt-v1', status);
  bytes(a.salt, 16, status); bytes(a.hash, 32, status);
}
const viewOf = u => ({ username: u.username, namespace: u.namespace, role: u.role, createdAt: u.createdAt, createdVia: u.createdVia, disabledAt: u.disabledAt, ...(u.legacyPassword === true ? { legacyPassword: true } : {}) });
const linkView = l => ({ id: l.id, createdBy: l.createdBy, createdAt: l.createdAt, expiresAt: l.expiresAt, maxUses: l.maxUses, joined: l.joined.map(j => ({ username: j.username, at: j.at })), revokedAt: l.revokedAt });

/** Canonical users.json text: fixed key order, no indentation. */
export function serializeUsers(serverId, state) {
  const text = JSON.stringify({
    format: FORMAT, version: VERSION, serverId,
    users: state.users.map(u => ({ username: u.username, namespace: u.namespace, role: u.role, account: accountOf(u.account), createdAt: u.createdAt, createdVia: u.createdVia, disabledAt: u.disabledAt, ...(u.legacyPassword === true ? { legacyPassword: true } : {}) })),
    teamLinks: state.teamLinks.map(l => ({ id: l.id, digest: l.digest, createdBy: l.createdBy, createdAt: l.createdAt, expiresAt: l.expiresAt, maxUses: l.maxUses, joined: l.joined.map(j => ({ username: j.username, at: j.at })), revokedAt: l.revokedAt })),
    setup: state.setup === null ? null : { digest: state.setup.digest, createdAt: state.setup.createdAt, expiresAt: state.setup.expiresAt },
  });
  check(Buffer.byteLength(text) <= MAX_BYTES, 507); return text;
}

/** Parses and validates users.json; the text must be canonical (re-serializing it yields the same bytes). */
export function parseUsers(text, serverId) {
  check(typeof text === 'string' && Buffer.byteLength(text) <= MAX_BYTES, 500);
  let parsed; try { parsed = JSON.parse(text); } catch { check(false, 500); }
  check(parsed && typeof parsed === 'object' && !Array.isArray(parsed) && Object.keys(parsed).join(',') === 'format,version,serverId,users,teamLinks,setup' && parsed.format === FORMAT && parsed.version === VERSION && parsed.serverId === serverId && Array.isArray(parsed.users) && Array.isArray(parsed.teamLinks), 500);
  check(parsed.users.length <= MAX_USERS && parsed.teamLinks.length <= MAX_LINKS, 500);
  const names = new Set(); const spaces = new Set(); const ids = new Set();
  const users = parsed.users.map(raw => {
    const keys = raw && typeof raw === 'object' ? Object.keys(raw).join(',') : '';
    check(keys === 'username,namespace,role,account,createdAt,createdVia,disabledAt' || keys === 'username,namespace,role,account,createdAt,createdVia,disabledAt,legacyPassword', 500);
    check(typeof raw.username === 'string' && OLD_NAME.test(raw.username) && !names.has(raw.username) && typeof raw.namespace === 'string' && asciiNamespace.test(raw.namespace) && !spaces.has(raw.namespace), 500);
    check((raw.role === 'admin' || raw.role === 'member') && safe(raw.createdAt) && (raw.disabledAt === null || safe(raw.disabledAt)) && typeof raw.createdVia === 'string' && /^(migrated|setup|team:[a-f0-9]{16})$/.test(raw.createdVia) && (raw.legacyPassword === undefined || raw.legacyPassword === true), 500);
    checkAccount(raw.account, 500); names.add(raw.username); spaces.add(raw.namespace);
    return { ...raw, account: accountOf(raw.account) };
  });
  const teamLinks = parsed.teamLinks.map(raw => {
    check(raw && typeof raw === 'object' && Object.keys(raw).join(',') === 'id,digest,createdBy,createdAt,expiresAt,maxUses,joined,revokedAt', 500);
    check(hex16.test(raw.id) && !ids.has(raw.id) && hex64.test(raw.digest) && typeof raw.createdBy === 'string' && OLD_NAME.test(raw.createdBy) && safe(raw.createdAt) && safe(raw.expiresAt) && (raw.maxUses === null || (Number.isInteger(raw.maxUses) && raw.maxUses >= 1 && raw.maxUses <= MAX_JOINED)) && (raw.revokedAt === null || safe(raw.revokedAt)) && Array.isArray(raw.joined) && raw.joined.length <= MAX_JOINED, 500);
    for (const j of raw.joined) check(j && typeof j === 'object' && Object.keys(j).join(',') === 'username,at' && typeof j.username === 'string' && OLD_NAME.test(j.username) && safe(j.at), 500);
    ids.add(raw.id); return { ...raw, joined: raw.joined.map(j => ({ username: j.username, at: j.at })) };
  });
  const s = parsed.setup;
  check(s === null || (s && typeof s === 'object' && Object.keys(s).join(',') === 'digest,createdAt,expiresAt' && hex64.test(s.digest) && safe(s.createdAt) && safe(s.expiresAt)), 500);
  const state = { users, teamLinks, setup: s === null ? null : { digest: s.digest, createdAt: s.createdAt, expiresAt: s.expiresAt } };
  check(serializeUsers(serverId, state) === text, 500);
  return state;
}

/** RAM persistence backend (tests, memoryRegistry). `fail` may throw to simulate a write error. */
export function memoryPersist(initial = null, { fail } = {}) {
  let text = initial;
  return {
    get text() { return text; },
    async read() { return text; },
    async write(next) { if (fail) await fail(next); text = next; },
    healthy() { return true; },
  };
}

/** users.json on disk: tmp wx 0600, fsync, compare with the last known bytes (else uncertain, 503), rename, directory fsync. */
export function filePersist({ file, fault = async () => {} }) {
  let known = null; let uncertain = false;
  const hashOf = text => createHash('sha256').update(text).digest('hex');
  async function diskHash() {
    let handle;
    try { handle = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW); } catch (error) { if (error.code === 'ENOENT') return null; throw error; }
    try { return hashOf(await handle.readFile('utf8')); } finally { await handle.close(); }
  }
  return {
    healthy() { return !uncertain; },
    async read() {
      let handle;
      try { handle = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW); }
      catch (error) { if (error.code === 'ENOENT') return null; throw Object.assign(Error('User registry unreadable'), { status: 500 }); }
      try {
        const stat = await handle.stat(); check(stat.isFile() && stat.nlink === 1 && (stat.mode & 0o077) === 0 && stat.size <= MAX_BYTES, 500);
        const data = Buffer.alloc(MAX_BYTES + 1); let used = 0;
        while (used < data.length) { const read = await handle.read(data, used, data.length - used, used); if (!read.bytesRead) break; used += read.bytesRead; }
        check(used <= MAX_BYTES, 500); const text = data.subarray(0, used).toString('utf8'); known = hashOf(text); return text;
      } finally { await handle.close(); }
    },
    async write(text) {
      check(!uncertain, 503);
      const directory = dirname(file); const temporary = join(directory, randomBytes(16).toString('hex') + '.users-tmp'); let renamed = false;
      try {
        const f = await open(temporary, 'wx', 0o600);
        try { await f.writeFile(text); await f.sync(); } finally { await f.close(); }
        await fault('beforeUsersRename');
        // Never overwrite a file another process changed (e.g. an offline command while this server runs).
        if (await diskHash() !== known) { uncertain = true; check(false, 503); }
        await rename(temporary, file); renamed = true; known = hashOf(text); await fault('afterUsersRename');
        const dir = await open(directory, 'r'); try { await dir.sync(); } finally { await dir.close(); }
      } catch (error) { if (renamed) uncertain = true; throw error; }
      finally { await unlink(temporary).catch(error => { if (error.code !== 'ENOENT') throw error; }); }
    },
  };
}

/** The device invariant (B2) as a pure function: the user whose roster holds this ID as active, or undefined. `rosters` is a Map username -> { isActive(id) }. */
export function activeDeviceOwner(rosters, id) {
  for (const [username, roster] of rosters) if (roster.isActive(id)) return username;
  return undefined;
}
/** True when `id` is not active in any roster except possibly `username`'s own. */
export function deviceAvailableFor(rosters, id, username) {
  for (const [name, roster] of rosters) if (name !== username && roster.isActive(id)) return false;
  return true;
}

function buildRegistry({ state: initial, persist, serverId, namespace, clock, limits, derive, readOnly }) {
  let state = initial; let chain = Promise.resolve();
  const dummySalt = randomBytes(16); const dummyHash = randomBytes(32);
  // Reservations are synchronous: they hold a secret and a name until commit or release.
  const reservations = new Set(); const pendingNames = new Map(); const pendingLinks = new Map(); let setupPending = 0;
  // Failure state: per source (backoff), per submitted name (fixed window, LRU) and global (fixed window).
  const sources = new Map(); const nameWindows = new Map(); let globalStart = null; let globalFailures = 0; let scryptBusy = false;
  const serial = task => { const result = chain.then(task); chain = result.catch(() => {}); return result; };
  const lower = name => name.toLowerCase();
  const cap = link => link.maxUses ?? MAX_JOINED;
  const closedAt = (link, now) => {
    if (link.revokedAt !== null) return link.revokedAt;
    if (link.joined.length >= cap(link)) return link.joined.at(-1)?.at ?? link.createdAt;
    return now >= link.expiresAt ? link.expiresAt : null;
  };
  const linkOpen = (link, now) => link.revokedAt === null && now < link.expiresAt && link.joined.length + (pendingLinks.get(link.id) ?? 0) < cap(link);
  const setupValid = now => state.setup !== null && now < state.setup.expiresAt;
  /** Drops links closed for over 30 days and, above 32 links, the oldest closed ones. */
  function compact(next, now) {
    next.teamLinks = next.teamLinks.filter(l => { const c = closedAt(l, now); return c === null || now - c <= LINK_KEEP; });
    while (next.teamLinks.length > MAX_LINKS) {
      const oldest = next.teamLinks.filter(l => closedAt(l, now) !== null).sort((a, b) => a.createdAt - b.createdAt)[0];
      if (!oldest) break; next.teamLinks = next.teamLinks.filter(l => l !== oldest);
    }
  }
  /** Runs `build` on a copy of the current state inside the write queue; the copy replaces the state only after a successful write. */
  const mutate = build => serial(async () => {
    check(persist.healthy(), 503); const now = clock(); const next = structuredClone(state);
    const result = build(next, now); compact(next, now);
    await persist.write(serializeUsers(serverId, next)); state = next; return result;
  });
  const find = name => state.users.find(u => u.username === name);
  const enabledAdmins = next => next.users.filter(u => u.role === 'admin' && u.disabledAt === null);
  // The actor is checked inside the write queue: a role or lock change made by an earlier mutation applies to later ones.
  const checkActor = (next, actor) => { const a = next.users.find(u => u.username === actor); check(a && a.role === 'admin' && a.disabledAt === null, 403); };
  const revokeBy = (next, name, now) => { for (const l of next.teamLinks) if (l.createdBy === name && l.revokedAt === null) l.revokedAt = now; };
  const sourceRecord = source => { const now = clock(); const r = sources.get(source); if (r && (now < r.last || now - r.last >= FAILURE_MEMORY)) sources.delete(source); return sources.get(source); };
  const failSource = source => {
    const now = clock(); const r = sourceRecord(source) ?? { f: 0, last: now }; sources.delete(source);
    r.f++; r.last = now; sources.set(source, r); if (sources.size > limits.maxKeys) sources.delete(sources.keys().next().value);
  };
  const expired = (start, now) => now < start || now - start >= WINDOW_MS;
  const retryFor = (start, now) => Math.max(1, Math.ceil((start + WINDOW_MS - now) / 1000));
  const nameWindow = (name, now) => { const w = nameWindows.get(name); if (w && expired(w.start, now)) { nameWindows.delete(name); return undefined; } return w; };
  const globalWindow = now => { if (globalStart !== null && expired(globalStart, now)) { globalStart = null; globalFailures = 0; } return globalStart; };
  function releaseReservation(r) {
    if (!reservations.delete(r)) return;
    const key = lower(r.username); pendingNames.delete(key);
    if (r.match.kind === 'setup') setupPending--;
    else { const p = pendingLinks.get(r.match.id) - 1; if (p > 0) pendingLinks.set(r.match.id, p); else pendingLinks.delete(r.match.id); }
  }
  return {
    list() { return state.users.map(viewOf); },
    get(username) { const u = find(username); return u ? viewOf(u) : undefined; },
    isEnabled(username) { const u = find(username); return Boolean(u) && u.disabledAt === null; },
    setupOpen() { return !readOnly && setupValid(clock()); },
    canCreate() { return !readOnly; },
    assertHealthy() { check(persist.healthy(), 503); },
    async verifyPassword(body, source = 'local') {
      const now = clock();
      // Shape first. A wrong shape counts on the source only: there is no usable name to key a window on.
      const shaped = body && typeof body === 'object' && typeof body.username === 'string' && OLD_NAME.test(body.username) && typeof body.password === 'string' && body.password.length > 0 && body.password.length <= 1024;
      if (!shaped) { failSource(source); check(false, 400); }
      // Order before scrypt: source backoff, window per submitted name (known or not: no enumeration), global window, one scrypt at a time.
      const r = sourceRecord(source);
      if (r?.f >= 3) { const until = r.last + Math.min(60, 2 ** (r.f - 3)) * 1000; check(now >= until, 429, Math.max(1, Math.ceil((until - now) / 1000))); }
      const name = body.username; const w = nameWindow(name, now);
      if (w) { nameWindows.delete(name); nameWindows.set(name, w); } // LRU touch
      if (w && w.count >= limits.passwordFailuresPerUser) check(false, 429, retryFor(w.start, now));
      const g = globalWindow(now);
      if (g !== null && globalFailures >= limits.passwordFailuresGlobal) check(false, 429, retryFor(g, now));
      check(!scryptBusy, 429, 1);
      // Exactly one scrypt for every outcome: unknown names run against a process-wide random salt and hash, disabled users against their real hash.
      const user = find(name); scryptBusy = true; let candidate;
      try {
        candidate = await derive(body.password, user ? bytes(user.account.salt, 16) : dummySalt);
        const matches = timingSafeEqual(candidate, user ? bytes(user.account.hash, 32) : dummyHash);
        if (!(matches && user && user.disabledAt === null)) {
          const at = clock(); failSource(source);
          const current = nameWindow(name, at) ?? { start: at, count: 0 }; current.count++; nameWindows.delete(name); nameWindows.set(name, current);
          if (nameWindows.size > limits.maxKeys) nameWindows.delete(nameWindows.keys().next().value);
          if (globalWindow(at) === null) { globalStart = at; globalFailures = 0; }
          globalFailures++; check(false, 401);
        }
        sources.delete(source); return viewOf(user);
      } finally { candidate?.fill(0); scryptBusy = false; }
    },
    matchSecret(secret) {
      if (readOnly || typeof secret !== 'string' || !hex32.test(secret)) return null;
      const now = clock(); const probe = Buffer.from(sha(secret), 'hex'); let found = null;
      // Every candidate is compared, there is no early exit.
      const hit = digest => timingSafeEqual(probe, Buffer.from(digest, 'hex'));
      if (state.setup !== null) { const same = hit(state.setup.digest); if (same && setupValid(now) && setupPending === 0) found ??= { kind: 'setup' }; }
      for (const link of state.teamLinks) { const same = hit(link.digest); if (same && linkOpen(link, now)) found ??= { kind: 'team', id: link.id }; }
      return found;
    },
    reserve(match, username) {
      check(!readOnly, 403); check(match && (match.kind === 'setup' || (match.kind === 'team' && typeof match.id === 'string')), 401);
      check(typeof username === 'string' && NEW_NAME.test(username), 400);
      const now = clock(); let digest;
      if (match.kind === 'setup') { check(setupValid(now) && setupPending === 0, 401); digest = state.setup.digest; }
      else { const link = state.teamLinks.find(l => l.id === match.id); check(link && linkOpen(link, now), 401); digest = link.digest; }
      const key = lower(username);
      check(!pendingNames.has(key) && !state.users.some(u => lower(u.username) === key), 409);
      check(state.users.length + pendingNames.size < MAX_USERS, 429);
      const reservation = { match: match.kind === 'setup' ? { kind: 'setup' } : { kind: 'team', id: match.id }, username, digest };
      reservations.add(reservation); pendingNames.set(key, true);
      if (match.kind === 'setup') setupPending++; else pendingLinks.set(match.id, (pendingLinks.get(match.id) ?? 0) + 1);
      return reservation;
    },
    release(reservation) { releaseReservation(reservation); },
    /** Consumes the reservation, also on failure (a later release is a no-op). The secret stays redeemable when this throws. */
    async commit(reservation, { username, account, namespace: userNamespace }) {
      try {
        check(reservations.has(reservation) && username === reservation.username, 400);
        checkAccount(account); check(typeof userNamespace === 'string' && hex32.test(userNamespace));
        return await mutate((next, now) => {
          // Everything is checked again: link and secret may have changed since reserve (revoked, expired, replaced).
          const key = lower(username); const { match } = reservation; let via;
          if (match.kind === 'setup') { check(next.setup !== null && now < next.setup.expiresAt && next.setup.digest === reservation.digest, 401); via = 'setup'; }
          else { const link = next.teamLinks.find(l => l.id === match.id); check(link && link.digest === reservation.digest && link.revokedAt === null && now < link.expiresAt && link.joined.length < cap(link), 401); via = 'team:' + link.id; }
          check(!next.users.some(u => lower(u.username) === key), 409); check(next.users.length < MAX_USERS, 429);
          check(userNamespace !== namespace && !next.users.some(u => u.namespace === userNamespace), 409);
          const user = { username, namespace: userNamespace, role: match.kind === 'setup' ? 'admin' : 'member', account: accountOf(account), createdAt: now, createdVia: via, disabledAt: null };
          next.users.push(user);
          if (match.kind === 'setup') next.setup = null; else next.teamLinks.find(l => l.id === match.id).joined.push({ username, at: now });
          return viewOf(user);
        });
      } finally { releaseReservation(reservation); }
    },
    /** Hashes a new account password under the same one-scrypt-at-a-time flag as `verifyPassword`. */
    async hashPassword(username, password) {
      check(typeof username === 'string' && OLD_NAME.test(username) && typeof password === 'string' && password.length >= 12 && password.length <= 1024, 400);
      check(!scryptBusy, 429, 1); scryptBusy = true; let hash;
      try {
        const salt = randomBytes(16); hash = await derive(password, salt);
        return { algorithm: 'scrypt-v1', salt: salt.toString('base64'), hash: hash.toString('base64') };
      } finally { hash?.fill(0); scryptBusy = false; }
    },
    async setDisabled(actor, username, disabled) {
      check(typeof disabled === 'boolean');
      return mutate((next, now) => {
        const target = next.users.find(u => u.username === username); check(target, 404); checkActor(next, actor);
        check(username !== actor, 409);
        if (disabled) { if (target.disabledAt === null && target.role === 'admin') check(enabledAdmins(next).length > 1, 409); }
        if (disabled === (target.disabledAt !== null)) return;
        target.disabledAt = disabled ? now : null; if (disabled) revokeBy(next, username, now);
      });
    },
    async remove(actor, username) {
      return mutate((next, now) => {
        const target = next.users.find(u => u.username === username); check(target, 404); checkActor(next, actor);
        check(username !== actor, 409); if (target.disabledAt === null && target.role === 'admin') check(enabledAdmins(next).length > 1, 409);
        revokeBy(next, username, now); next.users = next.users.filter(u => u !== target); return viewOf(target);
      });
    },
    async createTeamLink(actor, { expiresInDays, maxUses }) {
      check(!readOnly, 403);
      check(Number.isInteger(expiresInDays) && expiresInDays >= 1 && expiresInDays <= 30 && (maxUses === null || (Number.isInteger(maxUses) && maxUses >= 1 && maxUses <= MAX_JOINED)));
      return mutate((next, now) => {
        const admin = next.users.find(u => u.username === actor); check(admin && admin.role === 'admin' && admin.disabledAt === null, 403);
        check(next.teamLinks.filter(l => closedAt(l, now) === null).length < MAX_OPEN_LINKS, 429);
        const secret = randomBytes(16).toString('hex'); const digest = sha(secret);
        check(!next.teamLinks.some(l => l.digest === digest) && next.setup?.digest !== digest, 409);
        const id = randomBytes(8).toString('hex'); const expiresAt = now + expiresInDays * DAY;
        next.teamLinks.push({ id, digest, createdBy: actor, createdAt: now, expiresAt, maxUses, joined: [], revokedAt: null });
        return { id, secret, expiresAt };
      });
    },
    listTeamLinks() { return state.teamLinks.map(linkView); },
    async revokeTeamLink(actor, id) {
      return mutate((next, now) => {
        checkActor(next, actor);
        const link = next.teamLinks.find(l => l.id === id); check(link, 404);
        if (link.revokedAt === null) link.revokedAt = now;
      });
    },
    async revokeLinksBy(username) {
      if (!state.teamLinks.some(l => l.createdBy === username && l.revokedAt === null)) return;
      return mutate((next, now) => { revokeBy(next, username, now); });
    },
    async setPassword(username, account) {
      checkAccount(account);
      return mutate(next => {
        const user = next.users.find(u => u.username === username); check(user, 404);
        user.account = accountOf(account); delete user.legacyPassword;
      });
    },
    async newSetupCode() {
      check(!readOnly, 403);
      const secret = randomBytes(16).toString('hex');
      return mutate((next, now) => { next.setup = { digest: sha(secret), createdAt: now, expiresAt: now + SETUP_TTL }; return secret; });
    },
  };
}

const prepare = ({ clock, limits, derive }) => ({ clock, limits: { ...DEFAULT_REGISTRY_LIMITS, ...limits }, derive: derive ?? ((password, salt) => derivePassword(password, salt, 32, SCRYPT)) });

/** File-backed (or any `persist`-backed) registry. A missing users.json starts empty; the caller decides whether that is allowed. `derive` is injectable for tests. */
export async function createUserRegistry({ file, persist, serverId, namespace, clock = Date.now, limits = DEFAULT_REGISTRY_LIMITS, fault = async () => {}, derive }) {
  check(typeof serverId === 'string' && hex64.test(serverId) && typeof namespace === 'string' && asciiNamespace.test(namespace) && (persist !== undefined || typeof file === 'string'), 400);
  persist ??= filePersist({ file, fault });
  const text = await persist.read();
  const state = text === null ? { users: [], teamLinks: [], setup: null } : parseUsers(text, serverId);
  return buildRegistry({ state, persist, serverId, namespace, readOnly: false, ...prepare({ clock, limits, derive }) });
}

/** RAM registry with one admin (the former single account); it cannot create users, links or setup codes. */
export function memoryRegistry({ account, namespace, serverId, clock = Date.now, limits = DEFAULT_REGISTRY_LIMITS, derive }) {
  check(account && typeof account === 'object' && Object.keys(account).sort().join(',') === 'algorithm,hash,salt,username' && typeof account.username === 'string' && OLD_NAME.test(account.username) && account.algorithm === 'scrypt-v1');
  checkAccount({ algorithm: account.algorithm, salt: account.salt, hash: account.hash });
  check(typeof namespace === 'string' && asciiNamespace.test(namespace) && typeof serverId === 'string');
  const state = { users: [{ username: account.username, namespace, role: 'admin', account: accountOf(account), createdAt: clock(), createdVia: 'migrated', disabledAt: null }], teamLinks: [], setup: null };
  return buildRegistry({ state, persist: memoryPersist(), serverId, namespace, readOnly: true, ...prepare({ clock, limits, derive }) });
}
