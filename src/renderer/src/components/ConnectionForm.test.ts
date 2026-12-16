// @vitest-environment node
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it } from 'vitest';
import type { ConnectionNode } from '../../../shared/vault/types';
import { ConnectionForm } from './ConnectionForm';
import { rememberEditorTab } from '../editor-tabs';

const props = { nodes: [], initialParentId: '', busy: false, onSave: async () => true, onCancel: () => {} };
const render = (extra: object = {}) => renderToStaticMarkup(createElement(ConnectionForm, { ...props, protocol: 'ssh', ...extra } as never));

describe('ConnectionForm color', () => {
  it('has no hex text field, only the color picker with an id', () => {
    const html = render();
    expect(html).not.toContain('Farbe (optional, #RRGGBB)');
    expect(html).toMatch(/<input type="color" id="[^"]*-color"/);
  });
  it('shows Standard as the readable value without a color', () => {
    expect(render()).toMatch(/class="connection-color-value" id="[^"]*-color-value">Standard</);
  });
  it('shows the stored hex value next to the picker', () => {
    const connection = { id: 'c', type: 'connection', protocol: 'ssh', name: 'web', host: 'h', port: 22, username: 'u', tags: [], authentication: { method: 'agent' }, forwards: [], color: '#fbbf24' } as unknown as ConnectionNode;
    expect(render({ connection })).toMatch(/class="connection-color-value"[^>]*>#fbbf24</);
  });
});

describe('ConnectionForm tabs', () => {
  beforeEach(() => rememberEditorTab('connection'));
  const tabs = (html: string) => [...html.matchAll(/<button[^>]*role="tab"[^>]*>([^<]*)<\/button>/g)].map(match => match[1]);
  const panels = (html: string) => html.split('role="tabpanel"').slice(1);
  const counts: [string, number][] = [['ssh', 4], ['sftp', 3], ['kubernetes', 3], ['rdp', 2], ['powershell', 2], ['aicli', 2]];
  it.each(counts)('%s shows %i tabs', (protocol, count) => {
    expect(tabs(render({ protocol }))).toHaveLength(count);
    expect(panels(render({ protocol }))).toHaveLength(count);
  });
  it('labels the ssh tabs in order', () => {
    expect(tabs(render())).toEqual(['Verbindung', 'Sitzung', 'Weiterleitungen', 'Allgemein']);
  });
  it('uses button type and roving tabindex, only the first is selected', () => {
    const html = render();
    const buttons = [...html.matchAll(/<button[^>]*role="tab"[^>]*>/g)].map(match => match[0]);
    expect(buttons.every(button => button.includes('type="button"'))).toBe(true);
    expect(buttons[0]).toContain('aria-selected="true"');
    expect(buttons[0]).toContain('tabindex="0"');
    buttons.slice(1).forEach(button => { expect(button).toContain('aria-selected="false"'); expect(button).toContain('tabindex="-1"'); });
    expect(html).toContain('role="tablist"');
    expect(html).toContain('aria-label="Abschnitte der Verbindung"');
  });
  it('shows only the first panel and pairs ids', () => {
    const html = render();
    const parts = panels(html);
    expect(parts[0]).not.toMatch(/^[^>]*hidden/);
    parts.slice(1).forEach(part => expect(part.split('>')[0]).toContain('hidden=""'));
    const pairs = [...html.matchAll(/id="([^"]*-tab-(\w+))"[^>]*aria-controls="([^"]+)"/g)];
    expect(pairs).toHaveLength(4);
    for (const match of pairs) {
      expect(html).toContain(`id="${match[3]}" aria-labelledby="${match[1]}"`);
    }
  });
  it('has no details and the name before the tablist', () => {
    const html = render();
    expect(html).not.toContain('<details');
    expect(html.indexOf('-name"')).toBeLessThan(html.indexOf('role="tablist"'));
  });
  it('puts the ssh fields into their panels', () => {
    const parts = panels(render());
    for (const needle of ['-host"', '-username"', '-jumpHost"']) expect(parts[0]).toContain(needle);
    for (const needle of ['-loginCommands"', '-keepaliveSeconds"']) expect(parts[1]).toContain(needle);
    expect(parts[2]).toContain('Weiterleitung hinzufügen');
    for (const needle of ['type="color"', 'Zielordner', '-comment"', '-tags"']) expect(parts[3]).toContain(needle);
  });
  it('puts the cluster fields into their panels', () => {
    const parts = panels(render({ protocol: 'kubernetes' }));
    expect(parts[0]).toContain('-context"');
    expect(parts[1]).toContain('-namespace"');
    expect(parts[1]).toContain('-argoUrl"');
  });
  it('has exactly one icon id', () => {
    expect(render().match(/id="[^"]*-icon"/g)).toHaveLength(1);
  });
  it('shows Löschen… first in the action bar for existing connections only', () => {
    const connection = { id: 'c', type: 'connection', protocol: 'ssh', name: 'web', host: 'h', port: 22, username: 'u', tags: [], authentication: { method: 'agent' }, forwards: [] } as unknown as ConnectionNode;
    const html = render({ connection, onDelete: async () => true });
    expect(html.indexOf('Löschen…')).toBeGreaterThan(-1);
    expect(html.indexOf('Löschen…')).toBeLessThan(html.indexOf('Abbrechen'));
    expect(html).toMatch(/class="danger-button"[^>]*>Löschen…/);
    expect(render({ connection, isNew: true, onDelete: async () => true })).not.toContain('Löschen…');
    expect(render()).not.toContain('Löschen…');
  });
});

describe('ConnectionForm connect button', () => {
  // Local shells connect like every other entry; the tree menu also says "Verbinden".
  it.each(['powershell', 'cmd', 'bash', 'zsh', 'fish'])('labels %s with Verbinden', protocol => {
    const connection = { id: 'l', type: 'connection', protocol, name: 'local', tags: [] } as unknown as ConnectionNode;
    expect(render({ connection, protocol, onConnect: () => {} })).toMatch(/class="primary-button"[^>]*>Verbinden</);
  });
});
