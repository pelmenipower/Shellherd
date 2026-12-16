// @vitest-environment node
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { SyncAdminUser, SyncLabReply, SyncTeamLink } from '../../../shared/sync-lab';
import { TeamPanel, TeamSettings, loadTeam, openInDialog, type TeamAct, type TeamPanelProps } from './TeamSettings';

const user = (over: Partial<SyncAdminUser>): SyncAdminUser => ({ username: 'alice', role: 'member', createdAt: 1, createdVia: 'team', disabledAt: null, devices: 1, objects: 3, bytes: 1048576 * 1.25, ...over });
const link = (over: Partial<SyncTeamLink>): SyncTeamLink => ({ id: 'l1', createdBy: 'root', createdAt: 1, expiresAt: Date.now() + 86_400_000, maxUses: null, joined: [], revokedAt: null, ...over });
const base: TeamPanelProps = { phase: 'ready', error: null, host: 'sync.lan', selfName: 'root', users: [user({ username: 'root', role: 'admin', devices: 2, bytes: 1048576 * 1.5 }), user({})], links: [], busy: false, teamLink: null, copied: false,
  days: '7', max: '', now: Date.now(), onDays: () => {}, onMax: () => {}, onCreate: () => {}, onCopy: () => {}, onToggle: () => {}, onRemove: () => {}, onRevoke: () => {}, onOpenDialog: () => {} };
const view = (over: Partial<TeamPanelProps> = {}) => renderToStaticMarkup(createElement(TeamPanel, { ...base, ...over }));

describe('TeamPanel states', () => {
  it('shows only the loading text while connecting', () => {
    const markup = view({ phase: 'connecting' });
    expect(markup).toContain('Verbinde mit dem Server');
    expect(markup).not.toContain('<button');
  });
  it('shows the error and the dialog button when failed', () => {
    const markup = view({ phase: 'failed', error: 'authentication' });
    expect(markup).toContain('Benutzername oder Passwort ist falsch');
    expect(markup).toContain('Im Sync-Dialog öffnen');
    expect(markup.match(/<button/g)).toHaveLength(1);
  });
  it('lists users with badges, usage and the since date, and the own row has no buttons', () => {
    const markup = view();
    expect(markup).toContain('Benutzer auf sync.lan');
    expect(markup).toContain('2 Geräte · 1,5 MiB von 32 MiB');
    expect(markup).toContain('1 Gerät · 1,3 MiB von 32 MiB');
    expect(markup).toContain('>du<');
    expect(markup).toContain('>Admin<');
    expect(markup).toContain('seit ');
    const rows = markup.split('<li').slice(1);
    expect(rows[0]).not.toContain('Sperren');
    expect(rows[0]).not.toContain('Entfernen');
    expect(rows[1]).toContain('Sperren');
    expect(rows[1]).toContain('Entfernen');
  });
  it('offers enable and the disabled badge for a disabled user', () => {
    const markup = view({ users: [user({ username: 'root', role: 'admin' }), user({ disabledAt: 5 })] });
    expect(markup).toContain('gesperrt');
    expect(markup).toContain('Entsperren');
  });
  it('disables every control while an action runs', () => {
    const markup = view({ busy: true, teamLink: 'shellherd://join?x' });
    for (const button of markup.match(/<button[^>]*>/g)!) expect(button).toContain('disabled');
  });
  it('disables link creation for invalid limits', () => {
    expect(view({ days: '31' })).toMatch(/<button[^>]*disabled[^>]*>Einladungslink erzeugen/);
    expect(view({ days: '7', max: '5' })).not.toMatch(/<button[^>]*disabled[^>]*>Einladungslink erzeugen/);
  });
  it('shows a created link once with copy button and the once-hint', () => {
    expect(view()).not.toContain('sync-lab-code');
    const markup = view({ teamLink: 'shellherd://join?server=x&code=y' });
    expect(markup).toContain('<code class="sync-lab-code">shellherd://join?server=x&amp;code=y</code>');
    expect(markup).toContain('Kopieren');
    expect(markup).toContain('wird nur einmal angezeigt');
    expect(markup).not.toContain('Kopiert.');
    expect(view({ teamLink: 'x', copied: true })).toContain('Kopiert.');
  });
  it('lists open links with revoke and closed links greyed out without it', () => {
    expect(view()).toContain('Noch keine Einladungslinks.');
    const open = view({ links: [link({ maxUses: 5, joined: [{ username: 'bob', at: 2 }, { username: 'cy', at: 3 }] })] });
    expect(open).toContain('2 von 5 Beitritten');
    expect(open).toContain('Beigetreten: bob, cy');
    expect(open).toContain('Widerrufen<');
    expect(view({ links: [link({})] })).toContain('Noch niemand beigetreten');
    const closed = view({ links: [link({ revokedAt: 9 }), link({ id: 'l2', expiresAt: 1 }), link({ id: 'l3', maxUses: 1, joined: [{ username: 'a', at: 1 }] })] });
    expect(closed).toContain('Widerrufen am ');
    expect(closed).toContain('Abgelaufen');
    expect(closed).toContain('Aufgebraucht');
    expect(closed.split('Einladungslinks</h4>')[1]).not.toContain('>Widerrufen<');
  });
});

describe('TeamSettings', () => {
  it('starts in the loading state with no link and no confirmation', () => {
    const markup = renderToStaticMarkup(createElement(TeamSettings, { serverUrl: 'https://sync.lan/', busy: false, onOpenDialog: () => {} }));
    expect(markup).toContain('Verbinde mit dem Server');
    expect(markup).not.toContain('sync-lab-code');
  });
});

describe('loadTeam and openInDialog', () => {
  const recorder = (fail?: string) => {
    const kinds: string[] = [];
    const act: TeamAct = async draft => {
      kinds.push(draft.kind);
      if (draft.kind === fail) return { ok: false, code: 'authentication' } as SyncLabReply;
      return { ok: true, state: { phase: 'serverReady', admin: draft.kind === 'adminUsers' ? { users: [] } : undefined } } as SyncLabReply;
    };
    return { kinds, act };
  };
  it('runs close, connect, openSession, adminUsers, adminTeamLinks in order', async () => {
    const { kinds, act } = recorder();
    expect((await loadTeam(act, 'https://sync.example.net/')).ok).toBe(true);
    expect(kinds).toEqual(['close', 'connect', 'openSession', 'adminUsers', 'adminTeamLinks']);
  });
  it('stops at the first failure and never enrolls or pins', async () => {
    const { kinds, act } = recorder('openSession');
    expect(await loadTeam(act, 'https://sync.example.net/')).toEqual({ ok: false, code: 'authentication' });
    expect(kinds).toEqual(['close', 'connect', 'openSession']);
  });
  it('allows a private address with the private-network flag', async () => {
    const drafts: unknown[] = [];
    await loadTeam(async draft => { drafts.push(draft); return { ok: true, state: { phase: 'serverReady' } } as SyncLabReply; }, 'http://10.0.0.5:8443/');
    expect(drafts[1]).toEqual({ kind: 'connect', serverUrl: 'http://10.0.0.5:8443/', privateNetwork: true });
  });
  it('sends close before opening the sync dialog', async () => {
    const order: string[] = [];
    await openInDialog(async draft => { order.push(draft.kind); return { ok: true, state: { phase: 'idle' } } as SyncLabReply; }, () => order.push('open'));
    expect(order).toEqual(['close', 'open']);
  });
});
