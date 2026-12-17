// @vitest-environment node
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { Workspace } from '../../../shared/vault/types';
import { WelcomePage } from './WelcomePage';

// protocolAvailable reads window.desktopApi; absent means everything is available.
(globalThis as { window?: unknown }).window ??= {};

const ws = (id: string, name: string): Workspace => ({ id, name, layout: { type: 'pane', connectionIds: ['c1'] } });
const render = (props: Record<string, unknown> = {}) => renderToStaticMarkup(createElement(WelcomePage, {
  vaultName: 'Demo', version: 'dev', onShowReleaseNotes: () => {}, connectionCount: 1, workspaces: [], busy: false,
  onNewConnection: () => {}, onImport: () => {}, onOpenWorkspace: () => {}, ...props,
}));

describe('WelcomePage workspaces block', () => {
  it('shows the empty hint without workspaces', () => {
    const markup = render({ onManageWorkspaces: () => {} });
    expect(markup).toContain('id="welcome-workspaces"');
    expect(markup).toContain('class="welcome-empty"');
    expect(markup).toContain('Noch kein Workspace.');
    expect(markup).not.toContain('Workspaces verwalten');
  });
  it('lists recent workspaces first in MRU order, then the rest sorted without them', () => {
    const markup = render({ workspaces: [ws('1', 'ws10'), ws('2', 'ws2'), ws('3', 'beta'), ws('4', 'alpha')], recentWorkspaceIds: ['3', '1'] });
    expect(markup).toContain('<h3>Zuletzt benutzt</h3>');
    expect(markup).toContain('<h3>Alle Workspaces</h3>');
    const at = (name: string) => markup.indexOf(`<strong>${name}`);
    expect(at('beta')).toBeLessThan(at('ws10'));
    expect(at('ws10')).toBeLessThan(markup.indexOf('Alle Workspaces'));
    expect(markup.indexOf('Alle Workspaces')).toBeLessThan(at('alpha'));
    expect(at('alpha')).toBeLessThan(at('ws2'));
    expect(markup.match(/<strong>beta/g)).toHaveLength(1);
    expect(markup.match(/<strong>ws10/g)).toHaveLength(1);
  });
  it('has no h3 without recent entries', () => {
    const markup = render({ workspaces: [ws('1', 'b'), ws('2', 'a')], recentWorkspaceIds: ['gone'] });
    expect(markup).not.toContain('<h3');
    expect(markup.indexOf('<strong>a')).toBeLessThan(markup.indexOf('<strong>b'));
  });
  it('omits the "all" heading when every workspace is recent', () => {
    const markup = render({ workspaces: [ws('1', 'a')], recentWorkspaceIds: ['1'] });
    expect(markup).toContain('Zuletzt benutzt');
    expect(markup).not.toContain('Alle Workspaces');
  });
  it('marks the active and duplicate workspaces', () => {
    const markup = render({ workspaces: [ws('1', 'dev'), ws('2', 'DEV'), ws('3', 'prod')], activeWorkspaceId: '3' });
    expect(markup.match(/workspace-badge-duplicate">doppelt</g)).toHaveLength(2);
    expect(markup.match(/workspace-badge-active">aktiv</g)).toHaveLength(1);
  });
  it('offers the manage link only with a callback and at least one workspace', () => {
    expect(render({ workspaces: [ws('1', 'a')], onManageWorkspaces: () => {} })).toContain('link-button');
    expect(render({ workspaces: [ws('1', 'a')] })).not.toContain('Workspaces verwalten');
    expect(render({ onManageWorkspaces: () => {} })).not.toContain('link-button');
  });
  it('shows the new views tip', () => {
    expect(render()).toContain('ein Workspace speichert alle Ansichten, Tabs und Fenster unter einem Namen');
  });
});
