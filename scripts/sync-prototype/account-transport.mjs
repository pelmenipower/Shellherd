// Enrolled-device sessions transport encrypted sync objects; the server never sees the Vault password.
import { createHash, sign } from 'node:crypto';
import { boundedJson } from './http-common.mjs';
import { isVersion } from '../../src/shared/version-compare.mjs';
import { normalizeSyncServerUrl } from '../../src/shared/sync-server-url.mjs';
import { isDeviceName } from './device-name.mjs';
import { enrollmentBody, sessionProof, requestProofV3, signingKeyOf } from './device-proof.mjs';
import { validateSyncObject, isLegacyVaultObject } from './sync-object-wire.mjs';
const check = ok => { if (!ok) throw Error('Account sync rejected'); };
const HEX64 = /^[a-f0-9]{64}$/;
const HEX32 = /^[a-f0-9]{32}$/;
const HEX16 = /^[a-f0-9]{16}$/;
const NAMESPACE = /^[a-zA-Z0-9_-]{1,100}$/;
// New names start with an alphanumeric or underscore (no "." or ".."); migrated names keep the old, wider rule.
const NEW_USERNAME = /^[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,63}$/;
const ANY_USERNAME = /^[a-zA-Z0-9_.-]{1,64}$/;
const ROLES = ['admin', 'member'];
const exactKeys = (value, keys) => Boolean(value) && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).sort().join(',') === keys;
const EMPTY_SHA = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';
const sha = wire => createHash('sha256').update(wire).digest('hex');
export class AccountStore {
  #token; #closed = false; #vaultFixed = false;
  /** Storage namespace of the signed-in user; the server namespace until a session or account answer names another. */
  vault;
  #clientVersion;
  constructor(info, { signal, fetch: fetchImpl, clientVersion } = {}) {
    check(clientVersion === undefined || isVersion(clientVersion));
    this.#clientVersion = clientVersion;
    check(normalizeSyncServerUrl(info.serverUrl, { loopback: true, private: true }) === info.serverUrl && info.authentication === 'enrolled-device' && info.deviceSessions === true && HEX64.test(info.serverId) && /^[a-zA-Z0-9_-]{1,100}$/.test(info.namespace));
    this.info = info; this.signal = signal; this.fetch = fetchImpl; this.origin = new URL(info.serverUrl).origin; this.vault = info.namespace;
  }
  /** Every request but the anonymous probe carries the app version, only when the main process passed one. */
  #headers(extra = {}) { return this.#clientVersion === undefined ? extra : { ...extra, 'x-shellherd-client': this.#clientVersion }; }
  #setVault(namespace) {
    check(typeof namespace === 'string' && NAMESPACE.test(namespace) && (!this.#vaultFixed || namespace === this.vault));
    this.vault = namespace; this.#vaultFixed = true;
  }
  /** Bearer request that is also signed (v3 proof over method, path and body digest). */
  async #signed(identity, method, path, body, maxBytes = 4096) {
    check(!this.#closed && this.#token && !this.signal?.aborted && (body === undefined || typeof body === 'string'));
    const nonce = await this.#challenge();
    const signature = sign(null, Buffer.from(requestProofV3(this.info.serverId, this.info.namespace, this.origin, method, path, nonce, identity.id, body === undefined ? EMPTY_SHA : sha(body))), identity.signingKey).toString('base64');
    return boundedJson(new URL(path, this.info.serverUrl), { method, signal: this.signal, headers: this.#headers({ authorization: `Bearer ${this.#token}`, ...(body === undefined ? {} : { 'content-type': 'application/json' }), 'x-shellherd-device': identity.id, 'x-shellherd-nonce': nonce, 'x-shellherd-signature': signature }), ...(body === undefined ? {} : { body }) }, maxBytes, undefined, this.fetch);
  }
  async createAccount(identity, { kind, secret, username, password, name, ephemeral }) {
    check(!this.#closed && !this.signal?.aborted);
    check((kind === 'setup' || kind === 'team') && typeof secret === 'string' && HEX32.test(secret) && typeof username === 'string' && NEW_USERNAME.test(username)
      && typeof password === 'string' && password.length >= 20 && password.length <= 1024 && typeof ephemeral === 'boolean');
    const body = enrollmentBody(this.info.serverId, this.info.namespace, this.origin, identity.id, identity.signingPublicKey, identity.publicKey, name);
    const enrollment = [JSON.parse(body), sign(null, Buffer.from(body), identity.signingKey).toString('base64')];
    const result = await boundedJson(new URL('v1/users', this.info.serverUrl), { method: 'POST', signal: this.signal, headers: this.#headers({ 'content-type': 'application/json' }), body: JSON.stringify({ [kind]: secret, username, password, enrollment, ephemeral }) }, 4096, undefined, this.fetch);
    const { device } = result ?? {};
    check(!this.#closed && !this.signal?.aborted && exactKeys(result, 'device,namespace,role,username') && result.username === username && ROLES.includes(result.role)
      && typeof result.namespace === 'string' && NAMESPACE.test(result.namespace) && (!this.#vaultFixed || result.namespace === this.vault)
      && device && typeof device === 'object' && device.id === identity.id && isDeviceName(device.name) && Number.isSafeInteger(device.enrolledAt) && typeof device.ephemeral === 'boolean');
    this.#setVault(result.namespace);
    return { username: result.username, namespace: result.namespace, role: result.role };
  }
  async enroll(identity, { username, password, name, ephemeral }) {
    check(!this.#closed && !this.signal?.aborted);
    check(typeof username === 'string' && /^[a-zA-Z0-9_.-]{1,64}$/.test(username) && typeof password === 'string' && password.length > 0 && password.length <= 1024 && typeof ephemeral === 'boolean');
    const body = enrollmentBody(this.info.serverId, this.info.namespace, this.origin, identity.id, identity.signingPublicKey, identity.publicKey, name);
    const enrollment = [JSON.parse(body), sign(null, Buffer.from(body), identity.signingKey).toString('base64')];
    const { device } = await boundedJson(new URL('v1/devices', this.info.serverUrl), { method: 'POST', signal: this.signal, headers: this.#headers({ 'content-type': 'application/json' }), body: JSON.stringify({ username, password, enrollment, ephemeral }) }, 4096, undefined, this.fetch);
    check(!this.#closed && !this.signal?.aborted && device && typeof device === 'object' && device.id === identity.id && isDeviceName(device.name) && Number.isSafeInteger(device.enrolledAt) && typeof device.ephemeral === 'boolean');
    return { id: device.id, name: device.name, enrolledAt: device.enrolledAt, ephemeral: device.ephemeral };
  }
  async enrollWithInvite(identity, { secret, name, ephemeral }) {
    check(!this.#closed && !this.signal?.aborted);
    check(typeof secret === 'string' && HEX64.test(secret) && typeof ephemeral === 'boolean');
    const body = enrollmentBody(this.info.serverId, this.info.namespace, this.origin, identity.id, identity.signingPublicKey, identity.publicKey, name);
    const enrollment = [JSON.parse(body), sign(null, Buffer.from(body), identity.signingKey).toString('base64')];
    const { device, username } = await boundedJson(new URL('v1/devices', this.info.serverUrl), { method: 'POST', signal: this.signal, headers: this.#headers({ 'content-type': 'application/json' }), body: JSON.stringify({ enrollment, invite: secret, ephemeral }) }, 4096, undefined, this.fetch);
    check(!this.#closed && !this.signal?.aborted && device && typeof device === 'object' && device.id === identity.id && isDeviceName(device.name) && Number.isSafeInteger(device.enrolledAt) && typeof device.ephemeral === 'boolean' && typeof username === 'string' && /^[a-zA-Z0-9_.-]{1,64}$/.test(username));
    return { id: device.id, name: device.name, enrolledAt: device.enrolledAt, ephemeral: device.ephemeral, username };
  }
  async invite(identity, { secret, object }) {
    check(typeof secret === 'string' && HEX64.test(secret) && (object === null || (typeof object === 'string' && HEX64.test(object))));
    const result = await this.#signed(identity, 'POST', '/v1/invites', JSON.stringify({ secret, object }));
    check(!this.#closed && !this.signal?.aborted && Number.isSafeInteger(result.expiresAt)); return { expiresAt: result.expiresAt };
  }
  async #challenge() {
    const { nonce } = await boundedJson(new URL('v1/challenge', this.info.serverUrl), { signal: this.signal, headers: this.#headers() }, 4096, undefined, this.fetch);
    check(!this.#closed && !this.signal?.aborted && HEX64.test(nonce)); return nonce;
  }
  async openSession(identity) {
    check(!this.#closed && !this.signal?.aborted);
    const nonce = await this.#challenge();
    const signature = sign(null, Buffer.from(sessionProof(this.info.serverId, this.info.namespace, this.origin, nonce, identity.id)), identity.signingKey).toString('base64');
    const result = await boundedJson(new URL('v1/session', this.info.serverUrl), { method: 'POST', signal: this.signal, headers: this.#headers({ 'content-type': 'application/json' }), body: JSON.stringify({ device: identity.id, nonce, signature }) }, 4096, undefined, this.fetch);
    check(!this.#closed && !this.signal?.aborted && typeof result.token === 'string' && HEX64.test(result.token) && Number.isSafeInteger(result.expiresAt) && result.device === identity.id);
    // Old servers send no namespace: their storage namespace is the server namespace.
    const namespace = result.namespace ?? this.info.namespace;
    check(result.username === undefined || (typeof result.username === 'string' && ANY_USERNAME.test(result.username)));
    check(result.role === undefined || ROLES.includes(result.role));
    this.#setVault(namespace);
    this.#token = result.token;
    return { signedIn: true, expiresAt: result.expiresAt, device: result.device, namespace, ...(result.username === undefined ? {} : { username: result.username }), ...(result.role === undefined ? {} : { role: result.role }), ...(isVersion(result.serverVersion) ? { serverVersion: result.serverVersion } : {}) };
  }
  async devices() {
    const { devices } = await this.request('GET', '/v1/devices');
    check(Array.isArray(devices) && devices.length <= 64);
    const ids = new Set();
    for (const item of devices) {
      check(item && typeof item === 'object' && !Array.isArray(item) && Object.keys(item).sort().join(',') === 'enrolledAt,enrolledBy,ephemeral,id,name,revokedAt,self,signingKey');
      check(typeof item.id === 'string' && HEX64.test(item.id) && !ids.has(item.id)); ids.add(item.id);
      check(isDeviceName(item.name) && typeof item.signingKey === 'string');
      try { signingKeyOf(item.signingKey); } catch { check(false); }
      check(Number.isSafeInteger(item.enrolledAt) && (item.revokedAt === null || Number.isSafeInteger(item.revokedAt)) && typeof item.ephemeral === 'boolean' && (item.enrolledBy === null || (typeof item.enrolledBy === 'string' && HEX64.test(item.enrolledBy))));
    }
    // The server-provided self flag is dropped; callers compute it from identity.id.
    return devices.map(({ id, name, signingKey, enrolledAt, enrolledBy, revokedAt, ephemeral }) => ({ id, name, signingKey, enrolledAt, enrolledBy, revokedAt, ephemeral }));
  }
  async revoke(identity, id) {
    check(typeof id === 'string' && HEX64.test(id));
    const result = await this.#signed(identity, 'DELETE', `/v1/devices/${id}`);
    check(result.revoked === true); return { revoked: true };
  }
  async adminUsers() {
    const { users } = await this.request('GET', '/v1/admin/users');
    check(Array.isArray(users) && users.length <= 100);
    const names = new Set();
    for (const user of users) {
      check(exactKeys(user, 'bytes,createdAt,createdVia,devices,disabledAt,objects,role,username') && typeof user.username === 'string' && ANY_USERNAME.test(user.username) && !names.has(user.username)); names.add(user.username);
      check(ROLES.includes(user.role) && typeof user.createdVia === 'string' && /^(migrated|setup|team:[a-f0-9]{16})$/.test(user.createdVia)
        && [user.createdAt, user.devices, user.objects, user.bytes].every(Number.isSafeInteger) && (user.disabledAt === null || Number.isSafeInteger(user.disabledAt)));
    }
    return users.map(({ username, role, createdAt, createdVia, disabledAt, devices, objects, bytes }) => ({ username, role, createdAt, createdVia, disabledAt, devices, objects, bytes }));
  }
  async adminUser(identity, { username, action }) {
    check(typeof username === 'string' && ANY_USERNAME.test(username) && ['disable', 'enable', 'remove'].includes(action));
    // The name travels in the signed body, never in the path (B7).
    const result = await this.#signed(identity, 'POST', '/v1/admin/users/action', JSON.stringify({ username, action }));
    check(result.ok === true); return { ok: true };
  }
  async adminTeamLinks() {
    const { links } = await this.request('GET', '/v1/admin/team-links');
    check(Array.isArray(links) && links.length <= 32);
    const ids = new Set();
    for (const link of links) {
      check(exactKeys(link, 'createdAt,createdBy,expiresAt,id,joined,maxUses,revokedAt') && typeof link.id === 'string' && HEX16.test(link.id) && !ids.has(link.id)); ids.add(link.id);
      check(typeof link.createdBy === 'string' && ANY_USERNAME.test(link.createdBy) && Number.isSafeInteger(link.createdAt) && Number.isSafeInteger(link.expiresAt)
        && (link.maxUses === null || (Number.isSafeInteger(link.maxUses) && link.maxUses >= 1 && link.maxUses <= 100)) && (link.revokedAt === null || Number.isSafeInteger(link.revokedAt)));
      check(Array.isArray(link.joined) && link.joined.length <= 100 && link.joined.every(item => exactKeys(item, 'at,username') && typeof item.username === 'string' && ANY_USERNAME.test(item.username) && Number.isSafeInteger(item.at)));
    }
    return links.map(({ id, createdBy, createdAt, expiresAt, maxUses, joined, revokedAt }) => ({ id, createdBy, createdAt, expiresAt, maxUses, joined: joined.map(({ username, at }) => ({ username, at })), revokedAt }));
  }
  async adminCreateTeamLink(identity, { expiresInDays, maxUses }) {
    check(Number.isSafeInteger(expiresInDays) && expiresInDays >= 1 && expiresInDays <= 30 && (maxUses === null || (Number.isSafeInteger(maxUses) && maxUses >= 1 && maxUses <= 100)));
    const result = await this.#signed(identity, 'POST', '/v1/admin/team-links', JSON.stringify({ expiresInDays, maxUses }));
    check(exactKeys(result, 'expiresAt,id,secret') && typeof result.id === 'string' && HEX16.test(result.id) && typeof result.secret === 'string' && HEX32.test(result.secret) && Number.isSafeInteger(result.expiresAt));
    return { id: result.id, secret: result.secret, expiresAt: result.expiresAt };
  }
  async adminRevokeTeamLink(identity, id) {
    check(typeof id === 'string' && HEX16.test(id));
    const result = await this.#signed(identity, 'DELETE', `/v1/admin/team-links/${id}`);
    check(result.revoked === true); return { revoked: true };
  }
  async request(method, path, body, timeoutMs) {
    check(!this.#closed && this.#token && !this.signal?.aborted);
    check(typeof path === 'string' && path.startsWith('/v1/') && new URL(path, this.info.serverUrl).origin === new URL(this.info.serverUrl).origin);
    return boundedJson(new URL(path, this.info.serverUrl), { method, signal: this.signal, headers: this.#headers({ authorization: `Bearer ${this.#token}`, ...(body === undefined ? {} : { 'content-type': 'application/json' }) }), ...(body === undefined ? {} : { body }) }, undefined, timeoutMs, this.fetch);
  }
  async list() {
    const { objects } = await this.request('GET', `/v1/vaults/${this.vault}/objects`);
    check(Array.isArray(objects) && objects.length <= 100 && new Set(objects).size === objects.length && objects.every(id => typeof id === 'string' && /^[a-f0-9]{64}$/.test(id))); return objects;
  }
  async put(wire) {
    validateSyncObject(wire);
    // Time budget grows with the body (5 s plus 1 s per 64 KiB, at most 30 s).
    const result = await this.request('PUT', `/v1/vaults/${this.vault}/objects`, wire, Math.min(30_000, 5_000 + 1_000 * Math.ceil(Buffer.byteLength(wire) / 65_536)));
    check(result.id === sha(wire)); return result.id;
  }
  async get(id) {
    check(typeof id === 'string' && /^[a-f0-9]{64}$/.test(id));
    const result = await this.request('GET', `/v1/vaults/${this.vault}/objects/${id}`, undefined, 21_000); // upper bound for 1 MiB
    check(result.id === id && typeof result.wire === 'string' && sha(result.wire) === id); check(isLegacyVaultObject(result.wire) || (validateSyncObject(result.wire), true)); return result.wire;
  }
  async remove(id) {
    check(typeof id === 'string' && /^[a-f0-9]{64}$/.test(id));
    try {
      const result = await this.request('DELETE', `/v1/vaults/${this.vault}/objects/${id}`);
      check(result.removed === true); return true;
    } catch (error) { if (error.status === 404) return false; throw error; }
  }
  async refresh() { const result = await this.request('POST', '/v1/refresh'); check(Number.isSafeInteger(result.expiresAt)); return { expiresAt: result.expiresAt }; }
  async logout() { try { if (this.#token && !this.#closed) await this.request('POST', '/v1/logout'); } finally { this.close(); } }
  close() { this.#closed = true; this.#token = undefined; }
}
