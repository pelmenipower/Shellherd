// Central ciphertext-only transport prototype. No client crypto/decryption modules.
// This executable intentionally listens on loopback only. Not a production release.
import http from 'node:http';
import net from 'node:net';
import { createHash, createHmac, createPublicKey, randomBytes, timingSafeEqual, verify } from 'node:crypto';
import { mkdir, lstat, readdir, rename, rm, unlink, readFile, chmod } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { requestProof } from './http-proof.mjs';
import { normalizeSyncServerUrl } from '../../src/shared/sync-server-url.mjs';
import { compareVersions, isVersion } from '../../src/shared/version-compare.mjs';
import { createAccessRegistry } from './server-access.mjs';
import { createSessions } from './account-auth.mjs';
import { validateSyncObject, isLegacyVaultObject } from './sync-object-wire.mjs';
import { createDeviceRoster } from './device-roster.mjs';
import { createObjectStore } from './object-store.mjs';
import { activeDeviceOwner, deviceAvailableFor, memoryRegistry } from './user-registry.mjs';
import { enrollmentBody, sessionProof, requestProofV3, signingKeyOf, ed25519Spki, originOk } from './device-proof.mjs';
import { createRendezvous, deviceId } from './rendezvous.mjs';
import { DEFAULT_LIMITS, createLimiter, parseTrustedProxies, sourceOf } from './rate-limit.mjs';
const MAX = 1024 * 1024;
const sha = data => createHash('sha256').update(data).digest('hex');
const ascii = s => typeof s === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(s);
/** A client without the header (before 0.46) counts as this version. */
export const LEGACY_CLIENT = '0.45.0';
const NEW_NAME = /^[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,63}$/;
function check(ok, code = 400, retryAfter) { if (!ok) { const error = Error('Request rejected'); error.status = code; if (retryAfter !== undefined) error.retryAfter = retryAfter; throw error; } }
function base64(s, length) {
  check(typeof s === 'string' && s.length < MAX * 2); const bytes = Buffer.from(s, 'base64');
  check(bytes.toString('base64') === s && (length === undefined || bytes.length === length)); return bytes;
}
/**
 * `users` (file registry) makes `directory` the parent of one object store per user (`<directory>/<namespace>`).
 * `account` (single account, compatibility) keeps `directory` itself as the one store. Neither means the legacy device mode.
 */
export async function createSyncServer({ directory, serverId, namespace, devices = [], account = null, users = null, publicUrl = null, origin = null, initialPasswordFile = null, clock = () => Date.now(), adminPublicKey = null, adminDevices = [], accessFault, rosterFault, rendezvous = false, trustedProxy = false, limits = {}, enrollment = 'password', minClient = null, serverVersion = null }) {
  limits = { ...DEFAULT_LIMITS, ...limits };
  check(typeof serverId === 'string' && /^[a-f0-9]{64}$/.test(serverId) && ascii(namespace));
  check(account === null || users === null);
  const usersMode = users !== null; const accountMode = account !== null; const enrolledMode = usersMode || accountMode;
  check(Array.isArray(devices) && devices.length <= 16 && (enrolledMode ? devices.length === 0 && adminPublicKey === null && adminDevices.length === 0 : devices.length > 0));
  // The single account becomes a read-only registry with one admin; it is validated before the disk is touched.
  const registry = usersMode ? users : accountMode ? memoryRegistry({ account, namespace, serverId, clock, limits }) : null;
  check(typeof rendezvous === 'boolean' && (!rendezvous || enrolledMode));
  check(publicUrl === null || normalizeSyncServerUrl(publicUrl) === publicUrl);
  // The public origin is configured, never taken from the Host header; null means the listen origin (loopback tests and scenes).
  check(origin === null || originOk(origin));
  check(initialPasswordFile === null || typeof initialPasswordFile === 'string');
  check(enrollment === 'password' || enrollment === 'invite-only');
  check((minClient === null || isVersion(minClient)) && (serverVersion === null || isVersion(serverVersion)));
  check(trustedProxy === false || typeof trustedProxy === 'string' || typeof trustedProxy === 'function');
  if (typeof trustedProxy === 'string') trustedProxy = parseTrustedProxies(trustedProxy);
  const keys = new Map();
  for (const device of devices) {
    check(ascii(device.id) && !keys.has(device.id));
    keys.set(device.id, createPublicKey({ key: ed25519Spki(base64(device.signingKey, 32)), format: 'der', type: 'spki' }));
  }
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const dirStat = await lstat(directory);
  check(dirStat.isDirectory() && !dirStat.isSymbolicLink() && (dirStat.mode & 0o077) === 0, 500);
  function opaque(wire) {
    check(Buffer.byteLength(wire) <= MAX); const tuple = JSON.parse(wire);
    check(Array.isArray(tuple) && tuple.length === 5 && JSON.stringify(tuple) === wire);
    const [header, recipients, nonce, cipher, signature] = tuple;
    check(Array.isArray(header) && header.length === 6 && header[0] === 'shellherd-lab-snapshot-v1' && header[1] === namespace && ascii(header[2]) && ascii(header[3]) && Number.isSafeInteger(header[4]) && header[4] > 0);
    check(Array.isArray(header[5]) && header[5].length <= 16); header[5].forEach(p => base64(p, 32));
    check(Array.isArray(recipients) && recipients.length > 0 && recipients.length <= 16);
    for (const packet of recipients) { check(Array.isArray(packet) && packet.length === 3 && ascii(packet[0])); base64(packet[1], 32); base64(packet[2], 80); }
    base64(nonce, 24); check(base64(cipher).length >= 16); base64(signature, 64);
    return header[3];
  }
  const validateStored = enrolledMode ? wire => { if (!isLegacyVaultObject(wire)) validateSyncObject(wire); } : wire => { opaque(wire); };
  // Per user: object store, device roster, open enrollment codes (RAM only) and rendezvous broker.
  const states = new Map(); const pendingRosters = new Map();
  const sessions = enrolledMode ? createSessions({ clock, limits, isActive: (username, id) => registry.isEnabled(username) && (states.get(username)?.roster.isActive(id) ?? false) }) : null;
  const stateRosters = () => new Map([...states].map(([name, state]) => [name, state.roster]));
  const allRosters = () => new Map([...stateRosters(), ...pendingRosters]);
  async function loadUser({ username, namespace: userNamespace }) {
    const userDirectory = usersMode ? join(directory, userNamespace) : directory;
    const store = await createObjectStore({ directory: userDirectory, validateStored, clock });
    const roster = await createDeviceRoster({ directory: userDirectory, serverId, namespace, clock, fault: rosterFault });
    roster.hasSession = id => sessions.hasSession(username, id);
    const broker = rendezvous ? createRendezvous({ authorize: header => sessions.authorize(header), isActive: key => sessions.isActive(key), deviceOf: key => sessions.deviceOf(key), noiseKeyOf: id => roster.noiseKeyOf(id), clock, serverId }) : null;
    return { username, namespace: userNamespace, directory: userDirectory, store, roster, broker, invites: [] };
  }
  const access = await createAccessRegistry({ directory, serverId, namespace, devices, keys, adminPublicKey, adminDevices, clock, fault: accessFault });
  if (usersMode) {
    // Startup care: leftovers of an interrupted removal go; directories no user owns are kept and reported (never loaded, never deleted).
    const known = new Set(registry.list().map(user => user.namespace));
    for (const name of await readdir(directory)) {
      const removed = /^([a-zA-Z0-9_-]{1,100})\.removed-[a-f0-9]{16}$/.exec(name);
      if (removed) {
        // Still registered and its directory gone: a removal failed after the rename, so the data comes back instead of being deleted.
        if (known.has(removed[1]) && !(await readdir(directory)).includes(removed[1])) { await rename(join(directory, name), join(directory, removed[1])); console.error(`Restored user directory ${removed[1]}`); continue; }
        await rm(join(directory, name), { recursive: true, force: true }); continue;
      }
      if (!known.has(name)) console.error(`Ignoring unknown user directory ${name}`);
    }
    for (const view of registry.list()) states.set(view.username, await loadUser(view));
  } else if (accountMode) {
    const [view] = registry.list(); states.set(view.username, await loadUser(view));
  }
  // Legacy device mode: one store, no users.
  const legacyStore = enrolledMode ? null : await createObjectStore({ directory, validateStored, clock });
  // Stateless challenges: ts(8) || rand(8) || mac(16), mac = HMAC(process secret, tag || ts || rand). Only valid, consumed nonces are kept (until they expire).
  const nonceSecret = randomBytes(32); const spent = new Map(); const SPENT_MAX = 4096; const NONCE_TTL = 30_000;
  const nonceMac = payload => createHmac('sha256', nonceSecret).update('shellherd-nonce-v1').update(payload).digest().subarray(0, 16);
  const issueNonce = at => { const payload = Buffer.alloc(16); payload.writeBigUInt64BE(BigInt(at), 0); randomBytes(8).copy(payload, 8); return Buffer.concat([payload, nonceMac(payload)]).toString('hex'); };
  /** Returns the issue time of a fresh nonce and spends it, or null. A full set fails closed with 429 (no eviction: that would reopen replay). */
  const spendNonce = (value, at) => {
    if (typeof value !== 'string' || !/^[a-f0-9]{64}$/.test(value)) return null;
    const raw = Buffer.from(value, 'hex');
    if (!timingSafeEqual(raw.subarray(16), nonceMac(raw.subarray(0, 16)))) return null;
    const ts = Number(raw.readBigUInt64BE(0));
    if (!(ts <= at && at - ts < NONCE_TTL) || spent.has(value)) return null;
    if (spent.size >= SPENT_MAX) {
      for (const [nonce, issued] of spent) if (!(issued <= at && at - issued < NONCE_TTL)) spent.delete(nonce);
      check(spent.size < SPENT_MAX, 429, 1);
    }
    spent.set(value, ts); return ts;
  };
  // Open enrollment codes (RAM only). The keybox object an issuer attached is removed once the invite is spent or expired (B7).
  const INVITE_TTL = 600_000; const INVITE_GRACE = 600_000;
  const EMPTY_SHA = sha(Buffer.alloc(0));
  const redeemable = (e, at) => !e.revoked && e.consumedAt === null && at < e.expiresAt;
  const inviteDue = (e, at) => e.revoked || (e.consumedAt === null ? at >= e.expiresAt : at >= Math.max(e.expiresAt, e.consumedAt + INVITE_GRACE));
  // Best effort: a busy or failing removal is retried on the next run, a missing object counts as done.
  // One sweep at a time; object writes wait for a running one instead of being refused with 409 (N5).
  let sweeping = null;
  function sweepInvites(at) {
    sweeping ??= runSweep(at).finally(() => { sweeping = null; });
    return sweeping;
  }
  async function runSweep(at) {
    for (const state of [...states.values()]) for (const entry of [...state.invites]) {
      if (entry.removing || !inviteDue(entry, at)) continue;
      const drop = () => { const index = state.invites.indexOf(entry); if (index >= 0) state.invites.splice(index, 1); };
      if (entry.object === null) { drop(); continue; }
      entry.removing = true;
      try { state.store.assertHealthy(); await state.store.remove(entry.object); drop(); } catch (error) { if (error?.status === 404) drop(); else entry.removing = false; }
    }
  }
  const sweepTimer = enrolledMode ? setInterval(() => { void sweepInvites(clock()).catch(() => {}); }, 60_000) : null; sweepTimer?.unref();
  // Every step that adds or reactivates a device runs through this one queue, so a device id is active in at most one user (B2).
  let enrollChain = Promise.resolve();
  const enrolling = task => { const result = enrollChain.then(task); enrollChain = result.catch(() => {}); return result; };
  let accessBusy = false;
  /** Counts a malformed password-form attempt on the source (backoff) without a password check. */
  const failPassword = source => { void registry.verifyPassword(null, source).catch(() => {}); };
  const stateOf = key => { const state = states.get(sessions.userOf(key)); check(state, 401); return state; };
  const dropUserRuntime = username => {
    sessions.dropUser(username); const state = states.get(username);
    if (state) { state.broker?.clear(); for (const entry of state.invites) entry.revoked = true; }
  };
  let requests = 0; let windowStart = clock();
  const inflight = new Map();
  const limiter = createLimiter({ clock, maxKeys: limits.maxKeys });
  const budget = (key, capacity, perMinute = capacity) => { const result = limiter.take(key, { capacity, perMinute }); check(result.ok, 429, result.retryAfter); };
  const server = http.createServer({ maxHeaderSize: 8192, connectionsCheckingInterval: 1000 }, (request, response) => {
    const send = (status, value, retryAfter) => {
      if (response.destroyed || response.headersSent || response.writableEnded) return;
      const headers = { 'content-type': 'application/json', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', connection: 'close' };
      if (status === 429) headers['retry-after'] = String(retryAfter ?? 1);
      response.writeHead(status, headers);
      response.end(JSON.stringify(value));
    };
    void (async () => {
      const now = clock();
      if (enrolledMode) await sweepInvites(now).catch(() => {});
      const source = sourceOf(request, { trustedProxy });
      // Concurrent handlers per source (works behind a proxy too); released when the response closes.
      const concurrent = (inflight.get(source) ?? 0) + 1; inflight.set(source, concurrent);
      response.once('close', () => { const left = (inflight.get(source) ?? 1) - 1; if (left > 0) inflight.set(source, left); else inflight.delete(source); });
      check(concurrent <= limits.concurrentPerSource, 429, 1);
      budget('source:' + source, limits.source);
      const path = request.url; check(typeof path === 'string' && path.length < 512);
      // Per-source buckets first: only requests that pass them count against the global budget, so one source cannot exhaust it for all.
      if (request.method === 'GET' && path === '/v1/info') budget('info:' + source, limits.info);
      if (request.method === 'GET' && path === '/v1/challenge') budget('challenge:' + source, limits.challenge);
      if (enrolledMode && (path === '/v1/devices' || (usersMode && path === '/v1/users')) && request.method === 'POST') budget('enroll:' + source, limits.login);
      if (enrolledMode && path === '/v1/session' && request.method === 'POST') budget('session:' + source, limits.session);
      if (now - windowStart >= 60_000 || now < windowStart) { windowStart = now; requests = 0; }
      check(++requests <= limits.global, 429, Math.max(1, Math.ceil((windowStart + 60_000 - now) / 1000)));
      check(request.headers.origin === undefined && request.headers['transfer-encoding'] === undefined);
      if (request.method === 'GET' && path === '/v1/info') {
        check(request.headers['content-length'] === undefined || request.headers['content-length'] === '0');
        send(200, { service: 'shellherd-sync-prototype', protocol: 1, serverId, namespace, maxObjectBytes: MAX, deviceEnrollment: access.enabled, authentication: enrolledMode ? 'enrolled-device' : 'device', invites: enrolledMode, objectEpochs: enrolledMode, ...(enrolledMode ? { enrollment } : {}), clientVersion: true, ...(minClient !== null ? { minClient } : {}), deviceSessions: enrolledMode, objectFormat: enrolledMode ? 'sync-object' : 'device-snapshot', rendezvous, rendezvousProof: rendezvous, rendezvousNoise: rendezvous, origin, ...(usersMode ? { users: true, setupOpen: registry.setupOpen() } : {}) }); return;
      }
      // Minimum client version: only the budgets already taken are spent; no failure counter is touched. Without minClient the header is ignored.
      if (minClient !== null && !(request.method === 'GET' && path === '/v1/challenge')) {
        const header = request.headers['x-shellherd-client'];
        if (header !== undefined) check(isVersion(header), 400);
        if (compareVersions(header ?? LEGACY_CLIENT, minClient) < 0) throw Object.assign(Error('Request rejected'), { status: 426, body: { error: 'client-too-old', minClient } });
      }
      let rawBody = Buffer.alloc(0); // exact bytes of the last JSON body (the digest of a signed request covers them)
      const readJson = async (max, onFormError) => {
        // Total read deadline before authentication: a slow body is destroyed and counts as a malformed attempt.
        let timer; const deadline = new Promise((_resolve, reject) => { timer = setTimeout(() => { request.destroy(); reject(Object.assign(Error('Request rejected'), { status: 408 })); }, 3000); });
        const reading = (async () => {
          check(request.headers['content-type'] === 'application/json');
          const length = Number(request.headers['content-length']); check(Number.isSafeInteger(length) && length > 0 && length <= max, 413);
          const chunks = []; let used = 0; for await (const chunk of request) { used += chunk.length; check(used <= max, 413); chunks.push(chunk); }
          check(used === length); rawBody = Buffer.concat(chunks); const text = rawBody.toString('utf8'); const body = JSON.parse(text); check(JSON.stringify(body) === text); return body;
        })();
        reading.catch(() => {});
        try { return await Promise.race([reading, deadline]); }
        catch (error) { onFormError(); throw error; } // a malformed request counts as a failed attempt
        finally { clearTimeout(timer); }
      };
      const plain = value => value !== null && typeof value === 'object' && !Array.isArray(value);
      const sameKeys = (value, expected) => plain(value) && Object.keys(value).sort().join(',') === expected;
      const consumeNonce = value => spendNonce(value, now) !== null;
      const hex = v => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v);
      /** Checks the structure of an enrollment document bound to this server; the signature is verified by the caller or the roster. */
      const checkEnrollmentDocument = doc => {
        check(Array.isArray(doc) && doc.length === 2 && Array.isArray(doc[0]) && doc[0].length === 8 && typeof doc[1] === 'string');
        check(JSON.stringify(doc[0]) === enrollmentBody(...doc[0].slice(1)) && doc[0][1] === serverId && doc[0][2] === namespace && doc[0][3] === origin);
        // Cheap rejections (device id vs noise key, weak signing key) come before any expensive work.
        check(deviceId(doc[0][6]) === doc[0][4]); return signingKeyOf(doc[0][5]);
      };
      /** The signed-request proof shared by revocation, invites and admin writes; failures count on the session budget. */
      const verifySigned = (key, fresh, method, device, nonce, signature, bodySha) => {
        let valid = false;
        try {
          valid = fresh && device === sessions.deviceOf(key) && verify(null, Buffer.from(requestProofV3(serverId, namespace, origin, method, request.url, nonce, device, bodySha)), stateOf(key).roster.signingKeyOf(device), base64(signature, 64));
        } catch { valid = false; }
        if (!valid) { sessions.failSession(source); check(false, 401); }
        sessions.clearSession(source);
      };
      const signedHeaders = () => [request.headers['x-shellherd-device'], request.headers['x-shellherd-nonce'], request.headers['x-shellherd-signature']];
      const deviceShape = e => ({ id: e.id, name: e.name, enrolledAt: e.enrolledAt, ephemeral: e.ephemeral });
      const accountShape = (state, entry) => ({ device: deviceShape(entry), username: state.username, namespace: state.namespace, role: registry.get(state.username).role });
      if (enrolledMode && path === '/v1/devices' && request.method === 'POST') {
        const body = await readJson(16384, () => failPassword(source));
        const byInvite = sameKeys(body, 'enrollment,invite') || sameKeys(body, 'enrollment,ephemeral,invite');
        // Under invite-only the password form is refused before anything is counted or hashed.
        if (!byInvite && enrollment === 'invite-only' && (sameKeys(body, 'enrollment,password,username') || sameKeys(body, 'enrollment,ephemeral,password,username'))) check(false, 403);
        const reject = byInvite ? () => sessions.failSession(source) : () => failPassword(source);
        let doc;
        try {
          check(byInvite || sameKeys(body, 'enrollment,password,username') || sameKeys(body, 'enrollment,ephemeral,password,username'));
          check(body.ephemeral === undefined || typeof body.ephemeral === 'boolean');
          if (byInvite) check(hex(body.invite));
          doc = body.enrollment; checkEnrollmentDocument(doc);
        } catch (error) { reject(); throw error; }
        let enrolledBy = null; let owner;
        if (byInvite) {
          sessions.sessionGate(source);
          // Every open invite of every user is compared, no early exit.
          const wanted = createHash('sha256').update(body.invite, 'utf8').digest(); let match = null; let holder = null;
          for (const state of states.values()) for (const entry of state.invites) if (timingSafeEqual(entry.digest, wanted) && redeemable(entry, now)) { match = entry; holder = state; }
          if (!match) { sessions.failSession(source); check(false, 401); }
          match.consumedAt = now; enrolledBy = match.issuer; owner = holder; // spent at once, even if a later step fails
          check(owner.roster.isActive(match.issuer) && registry.isEnabled(owner.username), 401);
        } else {
          const view = await registry.verifyPassword({ username: body.username, password: body.password }, source);
          owner = states.get(view.username); check(owner, 401);
        }
        owner.roster.assertHealthy();
        const { entry, created } = await enrolling(async () => {
          check(deviceAvailableFor(allRosters(), doc[0][4], owner.username), 409);
          return owner.roster.enroll({ document: body.enrollment, ephemeral: body.ephemeral === true, origin, enrolledBy });
        });
        if (byInvite) sessions.clearSession(source);
        // The generated password of an older install is no longer needed once the migrated admin enrolled a device.
        if (initialPasswordFile && registry.get(owner.username)?.createdVia === 'migrated') await unlink(initialPasswordFile).catch(() => {});
        send(created ? 201 : 200, accountShape(owner, entry)); return;
      }
      if (usersMode && path === '/v1/users') {
        check(request.method === 'POST', 405);
        const body = await readJson(16384, () => sessions.failSession(source));
        const kind = sameKeys(body, 'enrollment,password,setup,username') || sameKeys(body, 'enrollment,ephemeral,password,setup,username') ? 'setup'
          : sameKeys(body, 'enrollment,password,team,username') || sameKeys(body, 'enrollment,ephemeral,password,team,username') ? 'team' : null;
        let doc; let signingKey;
        try {
          check(kind !== null); check(body.ephemeral === undefined || typeof body.ephemeral === 'boolean');
          check(typeof body[kind] === 'string' && /^[a-f0-9]{32}$/.test(body[kind]));
          check(typeof body.username === 'string' && NEW_NAME.test(body.username) && typeof body.password === 'string' && body.password.length >= 20 && body.password.length <= 1024);
          doc = body.enrollment; signingKey = checkEnrollmentDocument(doc);
          check(verify(null, Buffer.from(JSON.stringify(doc[0])), signingKey, base64(doc[1], 64)));
        } catch (error) { sessions.failSession(source); throw error; }
        const wantEphemeral = body.ephemeral === true; const id = doc[0][4];
        // Idempotent retry (a lost answer): this device is already active in this account with the same keys. The signed document proves the key; nothing changes.
        const existing = states.get(body.username); const known = existing?.roster.entry(id);
        if (existing && known && known.revokedAt === null && known.signingKey === doc[0][5] && existing.roster.noiseKeyOf(id) === doc[0][6] && known.ephemeral === wantEphemeral) {
          send(200, accountShape(existing, known)); return;
        }
        sessions.sessionGate(source);
        const match = registry.matchSecret(body[kind]);
        if (!match) { sessions.failSession(source); check(false, 401); }
        // The reservation is synchronous (before the first await): secret, name and capacity are held until commit or release.
        const reservation = registry.reserve(match, body.username);
        let candidate = null;
        try {
          check(activeDeviceOwner(allRosters(), id) === undefined, 412);
          const hashed = await registry.hashPassword(body.username, body.password); // shares the one-scrypt flag with password logins
          const userNamespace = randomBytes(16).toString('hex');
          candidate = await loadUser({ username: body.username, namespace: userNamespace });
          pendingRosters.set(body.username, candidate.roster);
          let entry;
          try {
            ({ entry } = await enrolling(async () => {
              check(deviceAvailableFor(allRosters(), id, body.username), 412);
              return candidate.roster.enroll({ document: doc, ephemeral: wantEphemeral, origin, enrolledBy: null });
            }));
            await registry.commit(reservation, { username: body.username, account: hashed, namespace: userNamespace }); // the commit point: users.json
          } finally { pendingRosters.delete(body.username); }
          states.set(body.username, candidate); sessions.clearSession(source);
          send(201, accountShape(candidate, entry)); return;
        } catch (error) {
          registry.release(reservation);
          // Nothing was committed: the directory goes, the secret stays redeemable.
          if (candidate && !states.has(body.username)) {
            await candidate.store.close().catch(() => {});
            // An uncertain commit may have left users.json pointing at this directory: keep it, the next start loads it.
            let healthy = true; try { registry.assertHealthy(); } catch { healthy = false; }
            if (healthy) await rm(candidate.directory, { recursive: true, force: true }).catch(() => {});
            else console.error('Keeping a user directory after an uncertain commit; restart the server');
          }
          throw error;
        }
      }
      if (enrolledMode && path === '/v1/devices' && request.method === 'GET') {
        check(request.headers['content-length'] === undefined || request.headers['content-length'] === '0');
        const key = sessions.authorize(request.headers.authorization); const state = stateOf(key);
        send(200, { devices: state.roster.list().map(d => ({ ...d, self: d.id === sessions.deviceOf(key) })) }); return;
      }
      if (enrolledMode && path === '/v1/session') {
        check(request.method === 'POST', 405);
        sessions.sessionGate(source);
        const body = await readJson(4096, () => sessions.failSession(source));
        // The nonce is spent first and always, whatever fails next.
        const fresh = plain(body) ? consumeNonce(body.nonce) : false;
        const reject = () => { sessions.failSession(source); check(false, 401); };
        if (!sameKeys(body, 'device,nonce,signature')) { sessions.failSession(source); check(false); }
        // The user is found through the device: an id is active in at most one account (B2).
        const owner = hex(body.device) ? activeDeviceOwner(stateRosters(), body.device) : undefined;
        if (!fresh || !hex(body.device) || !hex(body.nonce) || owner === undefined) reject();
        const state = states.get(owner);
        let valid = false;
        try { valid = verify(null, Buffer.from(sessionProof(serverId, namespace, origin, body.nonce, body.device)), state.roster.signingKeyOf(body.device), base64(body.signature, 64)); } catch { valid = false; }
        if (!valid) reject();
        check(registry.isEnabled(owner), 403); // a disabled account signs in nowhere, after a valid signature (no failure counted)
        sessions.clearSession(source); state.roster.touch(body.device);
        const view = registry.get(owner);
        send(200, { ...sessions.openSession(owner, body.device), device: body.device, username: owner, namespace: view.namespace, role: view.role, ...(serverVersion !== null ? { serverVersion } : {}) }); return;
      }
      const revocation = enrolledMode ? /^\/v1\/devices\/([a-f0-9]{64})$/.exec(path)?.[1] : undefined;
      if (revocation) {
        check(request.method === 'DELETE', 405);
        sessions.sessionGate(source);
        const [device, nonce, signature] = signedHeaders();
        const fresh = consumeNonce(nonce); // spent first and always, whatever fails next
        let key;
        try { key = sessions.authorize(request.headers.authorization); } catch (error) { sessions.failSession(source); throw error; }
        budget('device:' + sessions.deviceOf(key), limits.deviceWrites);
        const length = Number(request.headers['content-length'] ?? 0); check(Number.isSafeInteger(length) && length >= 0, 400); check(length <= 16384, 413); check(length === 0);
        verifySigned(key, fresh, 'DELETE', device, nonce, signature, EMPTY_SHA);
        check(sessions.authorize(request.headers.authorization) === key, 401);
        const state = stateOf(key); state.roster.assertHealthy();
        // Only the own roster: a device of another account is unknown here (404).
        await state.roster.revoke(revocation); sessions.dropDevice(state.username, revocation); state.broker?.dropDevice(revocation);
        for (const entry of state.invites) if (entry.issuer === revocation) entry.revoked = true; // K2: its open invites die with it
        await sweepInvites(now).catch(() => {});
        send(200, { revoked: true }); return;
      }
      if (enrolledMode && path === '/v1/invites') {
        check(request.method === 'POST', 405);
        sessions.sessionGate(source);
        const [device, nonce, signature] = signedHeaders();
        const fresh = consumeNonce(nonce); // spent first and always, whatever fails next
        let key;
        try { key = sessions.authorize(request.headers.authorization); } catch (error) { sessions.failSession(source); throw error; }
        budget('invite:' + sessions.deviceOf(key), limits.invite);
        const body = await readJson(4096, () => sessions.failSession(source));
        verifySigned(key, fresh, 'POST', device, nonce, signature, createHash('sha256').update(rawBody).digest('hex'));
        check(sessions.authorize(request.headers.authorization) === key, 401);
        const state = stateOf(key); check(state.roster.isActive(device), 401);
        check(sameKeys(body, 'object,secret') && hex(body.secret) && (body.object === null || hex(body.object)));
        if (body.object !== null) { check(state.store.has(body.object)); let kind; try { kind = validateSyncObject(await state.store.read(body.object)).kind; } catch { check(false); } check(kind === 'keybox'); }
        const digest = createHash('sha256').update(body.secret, 'utf8').digest();
        // A code is unique across all accounts: redemption finds its account through the code.
        check(![...states.values()].some(s => s.invites.some(e => timingSafeEqual(e.digest, digest))), 409);
        const unspent = state.invites.filter(e => !e.revoked && e.consumedAt === null);
        check(unspent.filter(e => e.issuer === device).length < 4 && unspent.length < 16, 429);
        state.invites.push({ digest, issuer: device, object: body.object, createdAt: now, expiresAt: now + INVITE_TTL, consumedAt: null, revoked: false, removing: false });
        send(201, { expiresAt: now + INVITE_TTL }); return;
      }
      if (usersMode && path.startsWith('/v1/admin/')) {
        const linkId = request.method === 'DELETE' ? /^\/v1\/admin\/team-links\/([a-f0-9]{16})$/.exec(path)?.[1] : undefined;
        const routes = { '/v1/admin/users': 'GET', '/v1/admin/users/action': 'POST', '/v1/admin/team-links': ['GET', 'POST'] };
        const allowed = linkId ? 'DELETE' : routes[path]; check(allowed !== undefined || /^\/v1\/admin\/team-links\/[a-f0-9]{16}$/.test(path), 404);
        check(linkId !== undefined || (Array.isArray(allowed) ? allowed : [allowed]).includes(request.method), 405);
        const write = request.method !== 'GET';
        let key; let body; let actor;
        if (!write) {
          check(request.headers['content-length'] === undefined || request.headers['content-length'] === '0');
          key = sessions.authorize(request.headers.authorization);
        } else {
          sessions.sessionGate(source);
          const [device, nonce, signature] = signedHeaders();
          const fresh = consumeNonce(nonce); // spent first and always, whatever fails next
          try { key = sessions.authorize(request.headers.authorization); } catch (error) { sessions.failSession(source); throw error; }
          budget('device:' + sessions.deviceOf(key), limits.deviceWrites);
          if (request.method === 'POST') body = await readJson(4096, () => sessions.failSession(source));
          else { const length = Number(request.headers['content-length'] ?? 0); check(Number.isSafeInteger(length) && length === 0, 400); }
          verifySigned(key, fresh, request.method, device, nonce, signature, request.method === 'POST' ? createHash('sha256').update(rawBody).digest('hex') : EMPTY_SHA);
          check(sessions.authorize(request.headers.authorization) === key, 401);
        }
        actor = stateOf(key).username;
        check(registry.get(actor)?.role === 'admin', 403);
        if (path === '/v1/admin/users') {
          send(200, { users: registry.list().map(user => { const state = states.get(user.username); const usage = state?.store.usage() ?? { objects: 0, bytes: 0 }; return { username: user.username, role: user.role, createdAt: user.createdAt, createdVia: user.createdVia, disabledAt: user.disabledAt, devices: state ? state.roster.list().filter(d => d.revokedAt === null).length : 0, objects: usage.objects, bytes: usage.bytes }; }) }); return;
        }
        if (path === '/v1/admin/team-links' && request.method === 'GET') { send(200, { links: registry.listTeamLinks() }); return; }
        if (path === '/v1/admin/team-links' && request.method === 'POST') {
          check(sameKeys(body, 'expiresInDays,maxUses'));
          send(201, await registry.createTeamLink(actor, { expiresInDays: body.expiresInDays, maxUses: body.maxUses })); return;
        }
        if (linkId) { await registry.revokeTeamLink(actor, linkId); send(200, { revoked: true }); return; }
        // POST /v1/admin/users/action: the name travels in the signed body, never in the path (B7).
        check(sameKeys(body, 'action,username') && typeof body.username === 'string' && /^[a-zA-Z0-9_.-]{1,64}$/.test(body.username) && body.username !== '.' && body.username !== '..' && ['disable', 'enable', 'remove'].includes(body.action));
        await adminAction(actor, body.username, body.action); send(200, { ok: true }); return;
      }
      if (enrolledMode && path === '/v1/logout') {
        check(request.method === 'POST' && Number(request.headers['content-length'] ?? 0) === 0);
        send(200, sessions.logout(request.headers.authorization)); return;
      }
      if (enrolledMode && path === '/v1/refresh') {
        check(request.method === 'POST' && Number(request.headers['content-length'] ?? 0) === 0);
        send(200, sessions.refresh(request.headers.authorization)); return;
      }
      if (rendezvous && path.startsWith('/v1/rendezvous/')) {
        const key = sessions.authorize(request.headers.authorization); const state = stateOf(key); budget('rendezvous:' + key, limits.rendezvousToken);
        await state.broker.handle(request, path, send); return;
      }
      if (request.method === 'GET' && path === '/v1/challenge') {
        check(request.headers['content-length'] === undefined || request.headers['content-length'] === '0');
        send(200, { nonce: issueNonce(now) }); return;
      }
      // Every object path is authorized first (401); only then the namespace is compared with the user's own (404), so namespaces cannot be told apart anonymously.
      let authorized = null; let state = null;
      if (enrolledMode && /^\/v1\/vaults\/[^/]+\/objects(\/.*)?$/.test(path)) { authorized = sessions.authorize(request.headers.authorization); state = stateOf(authorized); }
      const collection = `/v1/vaults/${state ? state.namespace : namespace}/objects`;
      const enrollmentId = /^\/v1\/enrollments\/([a-f0-9]{64})$/.exec(path)?.[1];
      const registration = path === '/v1/enrollments';
      const administration = path === '/v1/access' || path === '/v1/enrollments/pending';
      const control = registration || administration || Boolean(enrollmentId);
      check(path === collection || (path.startsWith(collection + '/') && /^[a-f0-9]{64}$/.test(path.slice(collection.length + 1))) || (control && access.enabled), 404);
      const methods = registration ? ['POST'] : enrollmentId ? ['GET', 'DELETE'] : path === '/v1/enrollments/pending' ? ['GET'] : path === collection || path === '/v1/access' ? ['GET', 'PUT'] : enrolledMode ? ['GET', 'DELETE'] : ['GET'];
      check(methods.includes(request.method), 405);
      const [device, nonce, signature] = signedHeaders();
      if (enrolledMode && ['PUT', 'DELETE'].includes(request.method)) budget('device:' + sessions.deviceOf(authorized), limits.deviceWrites);
      const store = state?.store ?? legacyStore;
      let since;
      if (!enrolledMode) {
        check(typeof device === 'string' && ascii(device), 401);
        since = spendNonce(nonce, now); check(since !== null, 401);
      }
      const length = Number(request.headers['content-length'] ?? 0);
      const limit = control ? 16384 : MAX;
      check(Number.isSafeInteger(length) && length >= 0 && length <= limit, 413);
      check(!['GET', 'DELETE'].includes(request.method) || length === 0);
      if (['PUT', 'POST'].includes(request.method)) check(request.headers['content-type'] === 'application/json' && length > 0 && (control || path === collection));
      const chunks = []; let bytes = 0;
      for await (const chunk of request) { bytes += chunk.length; check(bytes <= limit, 413); chunks.push(chunk); }
      check(bytes === length); const body = Buffer.concat(chunks).toString('utf8');
      let key;
      if (enrolledMode) check(sessions.authorize(request.headers.authorization) === authorized, 401);
      else {
        check(clock() >= since && clock() - since < 30_000, 401);
        const audience = publicUrl ?? `http://127.0.0.1:${server.address().port}/`;
        key = registration ? access.registrationKey(body, device) : keys.get(device) ?? (enrollmentId ? access.pendingKey(enrollmentId, device) : undefined);
        check(key, 401);
        check(verify(null, Buffer.from(requestProof(serverId, audience, request.method, path, nonce, device, body)), key, base64(signature, 64)), 401);
      }
      access.assertHealthy();
      if (registration) { send(202, access.enroll(body)); return; }
      if (enrollmentId) { send(200, request.method === 'GET' ? access.enrollmentStatus(enrollmentId, device) : access.withdraw(enrollmentId, device)); return; }
      if (administration) {
        check(access.isAdmin(device), 403);
        if (path === '/v1/enrollments/pending') send(200, { pending: access.listPending() });
        else if (request.method === 'GET') send(200, access.status());
        else {
          check(!accessBusy, 409); accessBusy = true;
          try { const document = JSON.parse(body); check(JSON.stringify(document) === body); send(200, await access.apply(document)); }
          finally { accessBusy = false; }
        }
        return;
      }
      if (request.method === 'DELETE') { await sweeping; await store.remove(path.slice(collection.length + 1)); send(200, { removed: true }); return; }
      if (request.method === 'GET') {
        if (path === collection) send(200, { objects: store.list() });
        else {
          const id = path.slice(collection.length + 1); check(store.has(id), 404); const wire = await store.read(id);
          access.assertHealthy(); const latest = keys.get(device);
          if (enrolledMode) check(sessions.authorize(request.headers.authorization) === authorized, 401);
          else check(latest && latest.export({ format: 'der', type: 'spki' }).equals(key.export({ format: 'der', type: 'spki' })), 401);
          send(200, { id, wire });
        }
        return;
      }
      if (enrolledMode) validateSyncObject(body); else check(opaque(body) === device, 403);
      await sweeping; const stored = await store.put(body);
      send(stored.created ? 201 : 200, { id: stored.id });
    })().catch(error => send(error.status ?? 400, error.status === 426 && error.body ? error.body : { error: 'request-rejected' }, error.retryAfter)).catch(() => {});
  });
  /** Admin action on another account. Removal drops the runtime state first, then the directory, then the register entry (K6). */
  async function adminAction(actor, username, action) {
    const target = registry.get(username); check(target, 404);
    if (action === 'enable') { await registry.setDisabled(actor, username, false); return; }
    if (action === 'disable') { await registry.setDisabled(actor, username, true); dropUserRuntime(username); await sweepInvites(clock()).catch(() => {}); return; }
    // Everything that can be refused is checked before anything is dropped.
    check(username !== actor, 409);
    if (target.disabledAt === null && target.role === 'admin') check(registry.list().filter(u => u.role === 'admin' && u.disabledAt === null).length > 1, 409);
    const state = states.get(username); dropUserRuntime(username); states.delete(username);
    // Puts the runtime back after a failed step; if even that fails, the original error still wins.
    const restore = async () => { try { states.set(username, await loadUser(target)); } catch { console.error(`Could not reload user directory ${target.namespace}; restart the server`); } };
    const removed = `${state.directory}.removed-${randomBytes(8).toString('hex')}`;
    try { await state.store.close(); await rename(state.directory, removed); }
    catch (error) { await restore(); throw error; }
    try { await registry.remove(actor, username); }
    catch (error) {
      // Without the rename back, reloading would create an empty directory and the next start would delete the real data; that start restores it instead.
      try { await rename(removed, state.directory); } catch { console.error(`Could not rename ${removed} back; restart the server to restore it`); throw error; }
      await restore(); throw error;
    }
    await rm(removed, { recursive: true, force: true }).catch(() => console.error(`Could not delete ${removed}; it is removed at the next start`));
  }
  server.requestTimeout = 15_000; server.headersTimeout = 5000; server.keepAliveTimeout = 2000; server.maxConnections = 256; server.maxHeadersCount = 32;
  server.on('clientError', (_error, socket) => socket.destroy());
  // Per-source connection cap; off behind a trusted proxy because every socket then comes from the proxy.
  let socketMode = false; const perSource = new Map();
  if (!trustedProxy) {
    server.on('connection', socket => {
      if (socketMode) return;
      const source = sourceOf({ socket, headers: {} });
      const count = (perSource.get(source) ?? 0) + 1;
      if (count > limits.connectionsPerSource) { socket.destroy(); return; }
      perSource.set(source, count);
      socket.once('close', () => { const left = (perSource.get(source) ?? 1) - 1; if (left > 0) perSource.set(source, left); else perSource.delete(source); });
    });
  }
  return { server, registry, info: { serverId, namespace }, async listen(port = 0, host = '127.0.0.1') {
    check(typeof host === 'string' && net.isIP(host) !== 0);
    await new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, host, resolve); });
    const shown = host === '0.0.0.0' || host === '::' ? '127.0.0.1' : net.isIPv6(host) ? `[${host}]` : host;
    const url = `http://${shown}:${server.address().port}/`;
    if (origin === null) origin = new URL(url).origin;
    return url;
  }, async listenSocket(socketPath) {
    check(origin !== null && typeof socketPath === 'string' && socketPath.startsWith('/'));
    let existing = null; try { existing = await lstat(socketPath); } catch (error) { if (error.code !== 'ENOENT') throw error; }
    if (existing) { check(existing.isSocket()); await unlink(socketPath); } // a stale socket of an earlier run
    // Behind the local proxy every peer is the socket; X-Forwarded-For always comes from it and the per-source connection cap does not apply.
    socketMode = true; trustedProxy = () => true;
    await new Promise((resolve, reject) => { server.once('error', reject); server.listen(socketPath, resolve); });
    await chmod(socketPath, 0o660);
    return socketPath;
  }, activeDevices: () => [...states.values()].reduce((sum, state) => sum + state.roster.activeCount(), 0), async close() {
    clearInterval(sweepTimer); for (const state of states.values()) state.broker?.clear();
    server.closeAllConnections(); await new Promise(resolve => server.close(resolve));
    for (const state of states.values()) await state.store.close();
    await legacyStore?.close();
  } };
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  try {
    const [configFile, directory, port = '8787'] = process.argv.slice(2);
    check(configFile && directory && /^\d{1,5}$/.test(port) && Number(port) > 0 && Number(port) <= 65535);
    const file = await readFile(configFile); check(file.length <= 16_384);
    const service = await createSyncServer({ ...JSON.parse(file.toString('utf8')), directory });
    const url = await service.listen(Number(port));
    console.log(`Development ciphertext server: ${url}`);
    for (const signal of ['SIGTERM', 'SIGINT']) process.once(signal, () => { void service.close(); });
  } catch { console.error('Cannot start development server. Expected: server.mjs SERVER_CONFIG.json PRIVATE_DATA_DIR [PORT]'); process.exitCode = 1; }
}
