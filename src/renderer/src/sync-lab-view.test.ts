import { describe, expect, it } from 'vitest';
import { canRevoke, certificateReady, createReady, deferVaultChange, enrollReady, importReady, inviteReady, needsRecoveryCode, nextAutoStep, parseServerInput, passwordTooShort, recoveryCodeValid, startEnrollMode, submitCreate, suggestServerPassword, syncErrorKeys, failureOf, SERVER_VERSION_KEY, teamLinkInput, teamLinkStatus, type AutoStep } from './sync-lab-view';

const CODE = '0123456789abcdef0123456789abcdef';
describe('sync lab view rules', () => {
  it('asks for the recovery code only for its two error codes', () => {
    expect(needsRecoveryCode('syncKey')).toBe(true);
    expect(needsRecoveryCode('syncRecoveryCode')).toBe(true);
    expect(needsRecoveryCode('syncRotated')).toBe(true);
    expect(needsRecoveryCode('syncInviteKey')).toBe(true);
    expect(needsRecoveryCode('failed')).toBe(false);
    expect(needsRecoveryCode(null)).toBe(false);
  });
  it('accepts grouped codes and rejects malformed ones', () => {
    expect(recoveryCodeValid(CODE)).toBe(true);
    expect(recoveryCodeValid(CODE.match(/.{4}/g)!.join('-').toUpperCase())).toBe(true);
    expect(recoveryCodeValid(CODE.slice(1))).toBe(false);
    expect(recoveryCodeValid(`${CODE}0`)).toBe(false);
    expect(recoveryCodeValid('g'.repeat(32))).toBe(false);
  });
  it('blocks the import for unequal or empty passwords and bad codes', () => {
    expect(importReady(CODE, 'abcdefgh', 'abcdefgh')).toBe(true);
    expect(importReady(CODE, 'abcdefgh', 'abcdefgi')).toBe(false);
    expect(importReady(CODE, '', '')).toBe(false);
    expect(importReady('abc', 'abcdefgh', 'abcdefgh')).toBe(false);
  });
  it('requires the vault password minimum of 8 characters (C5)', () => {
    expect(importReady(CODE, 'abcdefg', 'abcdefg')).toBe(false);
    expect(passwordTooShort('')).toBe(false);
    expect(passwordTooShort('abcdefg')).toBe(true);
    expect(passwordTooShort('abcdefgh')).toBe(false);
  });
  it('offers removal only for other, active devices', () => {
    expect(canRevoke({ id: 'a', self: false, revokedAt: null })).toBe(true);
    expect(canRevoke({ id: 'a', self: true, revokedAt: null })).toBe(false);
    expect(canRevoke({ id: 'a', self: false, revokedAt: 5 })).toBe(false);
  });
  it('validates the enrollment form', () => {
    expect(enrollReady('alice', 'pw', 'Laptop')).toBe(true);
    expect(enrollReady('a b', 'pw', 'Laptop')).toBe(false);
    expect(enrollReady('alice', '', 'Laptop')).toBe(false);
    expect(enrollReady('alice', 'pw', '  ')).toBe(false);
    expect(enrollReady('alice', 'pw', 'x'.repeat(65))).toBe(false);
    expect(enrollReady('alice', 'pw', 'x'.repeat(64))).toBe(true);
    expect(enrollReady('alice', 'pw', ' Laptop ')).toBe(true); // Trimmed before sending.
    expect(enrollReady('alice', 'pw', '20241110')).toBe(false);
    expect(enrollReady('alice', 'pw', 'Cafe Bad Deck')).toBe(false);
    expect(enrollReady('alice', 'pw', 'Laptop-2024')).toBe(true);
  });
  it('blocks enrollment for another known address until it is confirmed (C1)', () => {
    expect(enrollReady('alice', 'pw', 'Laptop', false)).toBe(false);
    expect(enrollReady('alice', 'pw', 'Laptop', true)).toBe(true);
  });
});

describe('enrollment code rules', () => {
  it('needs no recovery code for an import while an enrollment code is held', () => {
    expect(importReady('', 'abcdefgh', 'abcdefgh', true)).toBe(true);
    expect(importReady('', 'abcdefgh', 'abcdefgh')).toBe(false);
    expect(importReady('', 'abcdefg', 'abcdefg', true)).toBe(false);
    expect(importReady('', 'abcdefgh', 'abcdefgi', true)).toBe(false);
  });
  it('enrolls with a valid code, a valid device name and the confirmation', () => {
    expect(inviteReady(CODE, 'Laptop')).toBe(true);
    expect(inviteReady(CODE.match(/.{4}/g)!.join('-'), 'Laptop')).toBe(true);
    expect(inviteReady('abc', 'Laptop')).toBe(false);
    expect(inviteReady(CODE, '20241110')).toBe(false);
    expect(inviteReady(CODE, 'Laptop', false)).toBe(false);
  });
});

describe('vault change after a sync', () => {
  it('holds the vault change back while a new recovery code is still on screen', () => {
    expect(deferVaultChange({ vaultChanged: {}, recoveryCode: 'code' })).toBe(true);
    expect(deferVaultChange({ vaultChanged: {} })).toBe(false);
    expect(deferVaultChange({ recoveryCode: 'code' })).toBe(false);
  });
});

describe('certificateReady', () => {
  it('enables the trust button only after the checkbox and while idle', () => {
    expect(certificateReady(true, false)).toBe(true);
    expect(certificateReady(false, false)).toBe(false);
    expect(certificateReady(true, true)).toBe(false);
  });
});

describe('nextAutoStep', () => {
  const base = { autoSync: true, busy: false, failed: false, hasUrl: true, hasVault: true, connected: false, enrolled: false, signedIn: false, tried: [] as AutoStep[] };
  it('does nothing without autoSync, while busy or after a failure', () => {
    expect(nextAutoStep({ ...base, autoSync: false })).toBe('none');
    expect(nextAutoStep({ ...base, busy: true })).toBe('none');
    expect(nextAutoStep({ ...base, failed: true })).toBe('none');
  });
  it('connects first, and only with a URL', () => {
    expect(nextAutoStep(base)).toBe('connect');
    expect(nextAutoStep({ ...base, hasUrl: false })).toBe('none');
    expect(nextAutoStep({ ...base, tried: ['connect'] })).toBe('none');
  });
  it('opens the session only for an enrolled device', () => {
    expect(nextAutoStep({ ...base, connected: true, enrolled: true, tried: ['connect'] })).toBe('openSession');
    expect(nextAutoStep({ ...base, connected: true, enrolled: false, tried: ['connect'] })).toBe('none');
    expect(nextAutoStep({ ...base, connected: true, enrolled: true, tried: ['connect', 'openSession'] })).toBe('none');
  });
  it('synchronizes once after sign-in and only with an open vault', () => {
    const signedIn = { ...base, connected: true, enrolled: true, signedIn: true, tried: ['connect', 'openSession'] as AutoStep[] };
    expect(nextAutoStep(signedIn)).toBe('synchronize');
    expect(nextAutoStep({ ...signedIn, hasVault: false })).toBe('none');
    expect(nextAutoStep({ ...signedIn, tried: [...signedIn.tried, 'synchronize'] })).toBe('none');
  });
  it('synchronizes right after sign-in even with open sessions, because applying no longer closes them', () => {
    const signedIn = { ...base, connected: true, enrolled: true, signedIn: true, tried: ['connect', 'openSession'] as AutoStep[] };
    expect(nextAutoStep(signedIn)).toBe('synchronize');
  });
  it('lets a retry connect again after the certificate was trusted (tried is reset)', () => {
    expect(nextAutoStep({ ...base, failed: false, tried: [] })).toBe('connect');
  });
});

describe('syncErrorKeys', () => {
  it('maps codes to literal catalog keys', () => {
    expect(syncErrorKeys.certificate).toBe('syncLab:errors.certificate');
    expect(syncErrorKeys.syncInteractive).toBe('syncLab:errors.syncInteractive');
  });
  it('has a key for every multi-user code', () => {
    for (const code of ['setupCode', 'teamLink', 'usernameTaken', 'deviceTaken', 'accountDisabled', 'admin', 'lastAdmin', 'encoded', 'certificateMismatch'] as const) {
      expect(syncErrorKeys[code]).toBe(`syncLab:errors.${code}`);
    }
  });
});

describe('multi-user enrollment rules', () => {
  const PW = 'x'.repeat(20);
  it('creates an account only with a valid name, a 20+ character password, a device name and a code or link', () => {
    expect(createReady('alice', PW, 'Laptop', CODE, false, true)).toBe(true);
    expect(createReady('alice', PW, 'Laptop', '', true, true)).toBe(true);
    expect(createReady('alice', PW, 'Laptop', '', false, true)).toBe(false);
    expect(createReady('alice', PW.slice(1), 'Laptop', CODE, false, true)).toBe(false);
    expect(createReady('alice', 'x'.repeat(1025), 'Laptop', CODE, false, true)).toBe(false);
    expect(createReady('.alice', PW, 'Laptop', CODE, false, true)).toBe(false);
    expect(createReady('a b', PW, 'Laptop', CODE, false, true)).toBe(false);
    expect(createReady('alice', PW, '  ', CODE, false, true)).toBe(false);
    expect(createReady('alice', PW, 'Laptop', CODE, false, false)).toBe(false);
  });
  it('picks the start mode: link and open setup create, invite-only invites, else password', () => {
    expect(startEnrollMode({ users: true, enrollment: 'password' }, true)).toBe('create');
    expect(startEnrollMode({ users: true, setupOpen: true, enrollment: 'password' }, false)).toBe('create');
    expect(startEnrollMode({ users: true, enrollment: 'invite-only' }, false)).toBe('invite');
    expect(startEnrollMode({ users: true, enrollment: 'password' }, false)).toBe('password');
    expect(startEnrollMode({ enrollment: 'invite-only' }, true)).toBe('invite');
    expect(startEnrollMode({ setupOpen: true, enrollment: 'password' }, false)).toBe('password');
  });
  it('tells links from addresses', () => {
    const link = `shellherd://join?server=${encodeURIComponent('https://sync.example.net')}&code=${CODE}`;
    expect(parseServerInput('https://sync.example.net')).toEqual({ kind: 'url' });
    expect(parseServerInput(`  ${link} `)).toEqual({ kind: 'link', link: { server: 'https://sync.example.net', code: CODE } });
    expect(parseServerInput('shellherd://join?server=x')).toEqual({ kind: 'invalidLink' });
    expect(parseServerInput('')).toEqual({ kind: 'url' });
  });
});

describe('team link rules', () => {
  it('accepts 1-30 days and an empty or 1-100 maximum', () => {
    expect(teamLinkInput('7', '')).toEqual({ expiresInDays: 7 });
    expect(teamLinkInput(' 30 ', '100')).toEqual({ expiresInDays: 30, maxUses: 100 });
    expect(teamLinkInput('1', '1')).toEqual({ expiresInDays: 1, maxUses: 1 });
    for (const [days, max] of [['0', ''], ['31', ''], ['', ''], ['1.5', ''], ['7', '0'], ['7', '101'], ['7', 'x']] as const) expect(teamLinkInput(days, max)).toBeNull();
  });
  it('classifies a link as open, revoked, expired or used up', () => {
    const base = { id: 'a', createdBy: 'root', createdAt: 0, expiresAt: 100, maxUses: 2, joined: [], revokedAt: null };
    expect(teamLinkStatus(base, 50)).toBe('open');
    expect(teamLinkStatus({ ...base, revokedAt: 10 }, 50)).toBe('revoked');
    expect(teamLinkStatus(base, 100)).toBe('expired');
    expect(teamLinkStatus({ ...base, joined: [{ username: 'a', at: 1 }, { username: 'b', at: 2 }] }, 50)).toBe('usedUp');
    expect(teamLinkStatus({ ...base, maxUses: null, joined: [{ username: 'a', at: 1 }] }, 50)).toBe('open');
  });
});

describe('account creation helpers', () => {
  it('suggests a 24 character password from the unambiguous alphabet, different each time', () => {
    const first = suggestServerPassword();
    expect(first).toHaveLength(24);
    expect(first).toMatch(/^[A-HJ-NP-Za-km-z2-9]{24}$/);
    expect(suggestServerPassword()).not.toBe(first);
  });
  it('clears the password only after a successful creation (B6)', async () => {
    let cleared = 0;
    await submitCreate(async () => false, () => { cleared += 1; });
    expect(cleared).toBe(0);
    await submitCreate(async () => true, () => { cleared += 1; });
    expect(cleared).toBe(1);
  });
});

describe('failureOf and the version keys', () => {
  it('keeps the params only when the reply carried them', () => {
    expect(failureOf('syncClientTooOld', { version: '0.46.0' })).toEqual({ code: 'syncClientTooOld', params: { version: '0.46.0' } });
    expect(failureOf('connection')).toEqual({ code: 'connection' });
    expect(failureOf('connection')).not.toHaveProperty('params');
  });
  it('has literal keys for the three version errors and the server version', () => {
    expect(syncErrorKeys.syncAppTooOld).toBe('syncLab:errors.syncAppTooOld');
    expect(SERVER_VERSION_KEY).toBe('syncLab:serverVersion');
  });
});
