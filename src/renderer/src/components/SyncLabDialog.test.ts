// @vitest-environment node
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { DeviceNotices, EnrolledElsewhere, InviteCodeNotice, RotateConfirm, RemoveForeign, RecoveryCodeNotice, SyncDeviceList, SyncLabDialog, CertificateConfirm, CreateAccountForm, EnrollToggle, ErrorLine, ServerVersionLine, AppTooOldNotice } from './SyncLabDialog';

const CODE = '0123456789abcdef0123456789abcdef';
const device = (over: Record<string, unknown>) => ({ id: 'x', name: 'Laptop', enrolledAt: 1, revokedAt: null, ephemeral: false, self: false, enrolledVia: 'password' as const, ...over });
const html = (devices: ReturnType<typeof device>[]) => renderToStaticMarkup(createElement(SyncDeviceList, { devices, busy: false, onRevoke: () => {} }));

describe('RecoveryCodeNotice', () => {
  const markup = renderToStaticMarkup(createElement(RecoveryCodeNotice, { code: CODE, onNoted: () => {} }));
  it('shows the grouped code once with the noted button and no copy button', () => {
    expect(markup).toContain('0123-4567-89ab-cdef-0123-4567-89ab-cdef');
    expect(markup).toContain('sync-lab-code');
    expect(markup).toContain('Ich habe den Code notiert');
    expect(markup.match(/<button/g)).toHaveLength(1);
  });
});

describe('SyncLabDialog', () => {
  it('has no recovery code in a fresh render (also after close and reopen) and no state leak', () => {
    const open = () => renderToStaticMarkup(createElement(SyncLabDialog, { onClose: () => {}, onVaultChanged: () => {} }));
    for (const markup of [open(), open()]) {
      expect(markup).not.toContain('sync-lab-code');
      expect(markup).not.toContain('0123');
      expect(markup).not.toContain('Wiederherstellungscode');
    }
  });
});

describe('SyncDeviceList', () => {
  it('offers removal only for other, active devices', () => {
    expect(html([device({ self: true })])).not.toContain('Entfernen');
    expect(html([device({ revokedAt: 9 })])).not.toContain('Entfernen');
    expect(html([device({})]).match(/Entfernen/g)).toHaveLength(1);
  });
  it('marks self, temporary and removed devices and keeps server order', () => {
    const markup = html([device({ id: 'b', name: 'Zed', self: true }), device({ id: 'a', name: 'Amy', ephemeral: true, revokedAt: 3 })]);
    expect(markup).toContain('dieses Gerät');
    expect(markup).toContain('temporär');
    expect(markup).toContain('entfernt');
    expect(markup.indexOf('Zed')).toBeLessThan(markup.indexOf('Amy'));
  });
});

describe('H3.1 confirmations', () => {
  it('shows the warning with the old URL and an unchecked confirmation checkbox (C1)', () => {
    const markup = renderToStaticMarkup(createElement(EnrolledElsewhere, { url: 'https://old.example.net/', confirmed: false, busy: false, onChange: () => {} }));
    expect(markup).toContain('https://old.example.net/');
    expect(markup).toContain('Server-ID meldet');
    expect(markup).toContain('Ich habe die Adresse geprüft');
    expect(markup).toMatch(/type="checkbox"/);
    expect(markup).not.toContain('checked=""');
    expect(renderToStaticMarkup(createElement(EnrolledElsewhere, { url: 'u', confirmed: true, busy: false, onChange: () => {} }))).toContain('checked=""');
  });
  it('asks before the sync key is renewed with a yes and a cancel button (C2)', () => {
    const markup = renderToStaticMarkup(createElement(RotateConfirm, { busy: false, onYes: () => {}, onCancel: () => {} }));
    expect(markup).toContain('Sync-Schlüssel erneuern?');
    expect(markup).toContain('Jetzt erneuern');
    expect(markup).toContain('Abbrechen');
    expect(markup.match(/<button/g)).toHaveLength(2);
  });
  it('offers the foreign-versions opt-in and shows its warning only when checked (B8)', () => {
    const view = (versions: boolean) => renderToStaticMarkup(createElement(RemoveForeign, { versions, busy: false, onVersions: () => {}, onRemove: () => {} }));
    expect(view(false)).toContain('Auch verschlüsselte Versionen entfernen');
    expect(view(false)).not.toContain('verliert damit seine Serverhistorie');
    expect(view(true)).toContain('verliert damit seine Serverhistorie');
  });
});

describe('H4 enrollment codes and roster notices', () => {
  it('shows the grouped enrollment code once with the done button and no copy button', () => {
    const markup = renderToStaticMarkup(createElement(InviteCodeNotice, { code: CODE, onDone: () => {} }));
    expect(markup).toContain('0123-4567-89ab-cdef-0123-4567-89ab-cdef');
    expect(markup).toContain('sync-lab-code');
    expect(markup).toContain('Ich habe den Code übertragen');
    expect(markup.match(/<button/g)).toHaveLength(1);
  });
  it('shows how each device joined behind its date', () => {
    const markup = html([device({ id: 'a', name: 'Amy' }), device({ id: 'b', name: 'Bob', enrolledVia: 'invite', invitedBy: 'Amy' }), device({ id: 'c', name: 'Cid', enrolledVia: 'invite' })]);
    expect(markup).toContain('angemeldet mit Serverpasswort');
    expect(markup).toContain('angemeldet mit Anmeldecode von Amy');
    expect(markup).toContain('angemeldet mit Anmeldecode eines nicht mehr bekannten Geräts');
  });
  it('shows a new-device notice with its origin and an acknowledge button, also for a revived device', () => {
    const markup = renderToStaticMarkup(createElement(DeviceNotices, { newDevices: [{ id: 'n', name: 'Phone', enrolledVia: 'invite', invitedBy: 'Amy' }], revived: [{ id: 'r', name: 'Tablet' }], busy: false, onAcknowledge: () => {} }));
    expect(markup).toContain('Neues Gerät im Konto: Phone (angemeldet mit Anmeldecode von Amy)');
    expect(markup).toContain('Tablet war entfernt und ist laut Server wieder aktiv');
    expect(markup.match(/Zur Kenntnis genommen/g)).toHaveLength(2);
  });
  it('shows an own-invitation device as a quiet info notice with an acknowledge button', () => {
    const markup = renderToStaticMarkup(createElement(DeviceNotices, { newDevices: [{ id: 'n', name: 'Phone', enrolledVia: 'invite', ownInvite: true }], revived: [], busy: false, onAcknowledge: () => {} }));
    expect(markup).toContain('Mit deinem Anmeldecode angemeldet: Phone');
    expect(markup).toContain('sync-lab-notice-info');
    expect(markup).toContain('role="status"');
    expect(markup).not.toContain('role="alert"');
    expect(markup).toContain('Zur Kenntnis genommen');
  });
  it('renders nothing without notices', () => {
    expect(renderToStaticMarkup(createElement(DeviceNotices, { newDevices: [], revived: [], busy: false, onAcknowledge: () => {} }))).toBe('');
  });
});

describe('CertificateConfirm', () => {
  const FP = Array.from({ length: 32 }, (_, index) => index.toString(16).padStart(2, '0').toUpperCase()).join(':');
  const view = (over: Record<string, unknown>, checked = false) => renderToStaticMarkup(createElement(CertificateConfirm,
    { certificate: { hostname: 'sync.lan', fingerprint: FP, validTo: 0, ...over }, checked, busy: false, onChange: () => {}, onTrust: () => {} }));
  it('shows the fingerprint with the host, a disabled trust button and no copy button', () => {
    const markup = view({});
    expect(markup).toContain('sync-cert-fingerprint');
    expect(markup).toContain(FP);
    expect(markup).toContain('sync.lan');
    expect(markup).toContain('Der Fingerabdruck stimmt überein');
    expect(markup).toMatch(/<button[^>]*disabled[^>]*>Zertifikat vertrauen/);
    expect(markup.match(/<button/g)).toHaveLength(1);
    expect(markup).not.toContain('Achtung');
  });
  it('enables the button after the checkbox and warns with the previous fingerprint on change', () => {
    expect(view({}, true)).not.toMatch(/<button[^>]*disabled/);
    const changed = view({ previous: FP.replace('00', 'FF') }, true);
    expect(changed).toContain('Achtung: Der Fingerabdruck hat sich geändert');
    expect(changed).toContain('Bisher bestätigt');
    expect(changed.match(/sync-cert-fingerprint/g)).toHaveLength(2);
  });
});

describe('multi-user enrollment', () => {
  const toggle = (users: boolean) => renderToStaticMarkup(createElement(EnrollToggle, { users, mode: 'password', busy: false, onMode: () => {} }));
  it('offers the create mode only on multi-user servers', () => {
    expect(toggle(true)).toContain('Neuen Zugang anlegen');
    expect(toggle(true).match(/<button/g)).toHaveLength(3);
    expect(toggle(false)).not.toContain('Neuen Zugang anlegen');
    expect(toggle(false).match(/<button/g)).toHaveLength(2);
    expect(toggle(false)).toContain('Mit Benutzername und Passwort');
  });
  const form = (over: Record<string, unknown> = {}) => renderToStaticMarkup(createElement(CreateAccountForm, { id: 'f', busy: false, joinHost: null, setupCode: '', username: '', password: 'x'.repeat(24), deviceName: '', elsewhere: null,
    ready: false, onSetupCode: () => {}, onUsername: () => {}, onPassword: () => {}, onSuggest: () => {}, onDeviceName: () => {}, onElsewhere: () => {}, onSubmit: () => {}, ...over }));
  it('asks for the setup code without a link and names the host with one', () => {
    const withCode = form();
    expect(withCode).toContain('Einrichtungscode (32 Zeichen)');
    expect(withCode).toContain('Gilt 24 Stunden und genau einmal');
    expect(withCode).not.toContain('Einladungslink erkannt');
    const withLink = form({ joinHost: 'sync.lan' });
    expect(withLink).toContain('Einladungslink erkannt: Zugang auf sync.lan anlegen.');
    expect(withLink).not.toContain('Einrichtungscode');
  });
  it('shows the suggested password visibly, with a suggest button and the create button', () => {
    const markup = form();
    expect(markup).toContain('x'.repeat(24));
    expect(markup).toMatch(/<input[^>]*value="x{24}"[^>]*autoComplete="off"|<input[^>]*autoComplete="off"[^>]*value="x{24}"/);
    expect(markup).not.toMatch(/type="password"/);
    expect(markup).toContain('Neu vorschlagen');
    expect(markup).toContain('nur hier sichtbar');
    expect(markup).toContain('Zugang anlegen');
    expect(markup).not.toContain('Mindestens 20 Zeichen.');
  });
  it('flags a password below 20 characters and disables the button until ready', () => {
    expect(form({ password: 'short' })).toContain('Mindestens 20 Zeichen.');
    expect(form()).toMatch(/<button[^>]*disabled[^>]*>Zugang anlegen/);
    expect(form({ ready: true })).not.toMatch(/<button[^>]*disabled[^>]*>Zugang anlegen/);
    expect(form({ busy: true, ready: true })).toContain('Zugang wird angelegt');
  });
  it('shows the elsewhere warning first when the server is known at another address', () => {
    expect(form({ elsewhere: { url: 'https://old.example.net/', confirmed: false } })).toContain('https://old.example.net/');
  });
  it('shows the link fingerprint note above the checkbox and the dialog starts without admin text', () => {
    const FP = Array.from({ length: 32 }, (_, index) => index.toString(16).padStart(2, '0').toUpperCase()).join(':');
    const markup = renderToStaticMarkup(createElement(CertificateConfirm, { certificate: { hostname: 'h', fingerprint: FP, validTo: 0, fromLink: true }, checked: true, busy: false, onChange: () => {}, onTrust: () => {} }));
    expect(markup).toContain('Der Fingerabdruck stimmt mit dem Einladungslink überein.');
    expect(markup.indexOf('mit dem Einladungslink')).toBeLessThan(markup.indexOf('type="checkbox"'));
    expect(markup).toContain('checked=""');
  });
});

describe('version texts', () => {
  it('fills the version into the error text inside the alert', () => {
    const markup = renderToStaticMarkup(createElement(ErrorLine, { failure: { code: 'syncClientTooOld', params: { version: '99.0.0' } } }));
    expect(markup).toContain('role="alert"');
    expect(markup).toContain('field-error');
    expect(markup).toContain('Shellherd 99.0.0 oder neuer');
    expect(markup).not.toContain('{{');
  });
  it('renders an error without params unchanged', () => {
    expect(renderToStaticMarkup(createElement(ErrorLine, { failure: { code: 'connection' } }))).toContain('role="alert"');
  });
  it('shows the server version as a caption', () => {
    const markup = renderToStaticMarkup(createElement(ServerVersionLine, { version: '0.46.1' }));
    expect(markup).toContain('sync-lab-caption');
    expect(markup).toContain('Server-Version 0.46.1');
  });
  it('shows the too-new hint as a notice with the version', () => {
    const markup = renderToStaticMarkup(createElement(AppTooOldNotice, { version: '0.47.0' }));
    expect(markup).toContain('sync-lab-notice');
    expect(markup).toContain('Shellherd 0.47.0 oder neuer');
  });
});
