// @vitest-environment node
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { VaultSettings } from '../../../shared/vault/types';
import { TreeActionsDialog } from './TreeActionsDialog';

const settings = { autoLockMinutes: 5, confirmBeforeClosingSession: true,
  treeActions: { ssh: { doubleClick: 'files', quick: ['connect', 'docker', 'edit'] } } } as unknown as VaultSettings;
const render = (busy = false, initialGroup: 'ssh' | 'folder' = 'ssh') => renderToStaticMarkup(createElement(TreeActionsDialog,
  { settings, initialGroup, busy, onSave: async () => true, onClose: () => {} }));
const at = (markup: string, text: string) => markup.indexOf(text);

describe('TreeActionsDialog', () => {
  it('opens instantly as a labelled dialog', () => {
    const markup = render();
    expect(markup).toContain('data-instant=""');
    expect(markup).toContain('tree-actions-dialog');
    expect(markup).toContain('Bedienung des Verbindungsbaums');
    expect(markup).toContain('aria-labelledby');
  });
  it('offers the six groups as tabs in a fixed order, without an "applies to" select', () => {
    const markup = render();
    const tabs = markup.slice(at(markup, 'role="tablist"'), at(markup, 'role="tabpanel"'));
    expect((tabs.match(/role="tab"/g) ?? []).length).toBe(6);
    const labels = ['>SSH<', '>SFTP<', '>Remotedesktop<', '>Lokale Terminals und KI-Agenten<', '>Kubernetes-Cluster<', '>Ordner<'].map(l => at(tabs, l));
    expect(labels.every(i => i > -1)).toBe(true);
    expect([...labels].sort((x, y) => x - y)).toEqual(labels);
    expect(markup).not.toContain('Gilt für</label>');
    expect(markup).toContain('Gilt für alle Einträge dieses Typs');
  });
  it.each([['ssh', 'SSH'], ['folder', 'Ordner']] as const)('activates only the initial tab (%s)', (group, label) => {
    const tabs = render(false, group).match(/<button[^>]*role="tab"[^>]*>[^<]*<\/button>/g) ?? [];
    const selected = tabs.filter(tab => tab.includes('aria-selected="true"'));
    expect(selected.length).toBe(1);
    expect(selected[0]).toContain(`>${label}<`);
    expect(selected[0]).toContain('tabindex="0"');
    expect(tabs.filter(tab => tab.includes('tabindex="-1"')).length).toBe(5);
  });
  it('labels the tabpanel by the active tab', () => {
    const markup = render(false, 'folder');
    const tab = markup.match(/<button[^>]*id="([^"]+)"[^>]*aria-selected="true"/)![1]!;
    expect(markup).toMatch(/<section role="tabpanel"[^>]*aria-labelledby="/);
    expect(markup).toContain(`aria-labelledby="${tab}"`);
  });
  it('puts the double-click select before the context menu bar heading', () => {
    const panel = render().slice(at(render(), 'role="tabpanel"'));
    expect(at(panel, 'Doppelklick')).toBeGreaterThan(-1);
    expect(at(panel, 'Doppelklick')).toBeLessThan(at(panel, 'Leiste im Kontextmenü'));
  });
  it('selects the stored double-click action', () => {
    expect(render()).toContain('<option value="files" selected="">SFTP öffnen');
  });
  it('lists the quick actions in order with move and remove buttons', () => {
    const list = render().split('tree-actions-list')[1]!;
    const a = at(list, 'SSH verbinden'), b = at(list, 'Docker öffnen'), c = at(list, 'Bearbeiten…');
    expect(a).toBeGreaterThan(-1);
    expect(a).toBeLessThan(b);
    expect(b).toBeLessThan(c);
    expect(list).toContain('tabindex="0"');
    expect(list).toContain('aria-label="Docker öffnen nach oben"');
    expect(list).toContain('aria-label="Docker öffnen entfernen"');
    // The first entry cannot move up.
    const upFirst = list.slice(list.lastIndexOf('<button', at(list, 'aria-label="SSH verbinden nach oben"')));
    expect(upFirst.slice(0, upFirst.indexOf('>'))).toContain('disabled=""');
  });
  it('makes the list items draggable unless busy', () => {
    const list = render().split('tree-actions-list')[1]!;
    expect((list.match(/draggable="true"/g) ?? []).length).toBe(3);
    expect(render(true).split('tree-actions-list')[1]).not.toContain('draggable="true"');
  });
  it('previews only the menu bar with all labels and no buttons', () => {
    const markup = render();
    const preview = markup.slice(markup.indexOf('tree-actions-preview"'), markup.indexOf('</section>', markup.indexOf('tree-actions-preview"')));
    expect(preview).toContain('aria-hidden="true"');
    expect(preview).not.toContain('tree-actions-preview-row');
    expect(preview).not.toContain('data-action="more"');
    for (const label of ['SSH verbinden', 'Docker öffnen', 'Bearbeiten…']) expect(preview).toContain(label);
    expect(preview).not.toContain('<button');
  });
  it('says so when the bar is empty', () => {
    const empty = renderToStaticMarkup(createElement(TreeActionsDialog, { settings: { ...settings, treeActions: { ssh: { doubleClick: 'connect', quick: [] } } } as unknown as VaultSettings,
      initialGroup: 'ssh', busy: false, onSave: async () => true, onClose: () => {} }));
    expect(empty).toContain('Keine Leiste im Kontextmenü.');
    expect(render()).not.toContain('Keine Leiste im Kontextmenü.');
  });
  it('has the form actions and offers only candidates for adding', () => {
    const markup = render();
    expect(markup).toContain('Standard wiederherstellen');
    expect(markup).toContain('Abbrechen');
    expect(markup).toContain('Speichern');
    const add = markup.slice(markup.indexOf('aria-label="Aktion hinzufügen"'));
    expect(add.slice(0, add.indexOf('</select>'))).not.toContain('>Docker öffnen<');
  });
  it('locks the inputs while busy', () => {
    expect(render(true)).toMatch(/<select[^>]*disabled=""/);
  });
});
