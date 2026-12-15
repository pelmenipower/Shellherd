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
  it('offers the six groups with the scope hint, preselecting the initial group', () => {
    const markup = render();
    const scope = markup.slice(at(markup, 'Gilt für'), at(markup, 'Doppelklick'));
    expect((scope.match(/<option/g) ?? []).length).toBe(6);
    expect(scope).toContain('<option value="ssh" selected="">SSH-Verbindungen');
    expect(markup).toContain('Gilt für alle Einträge dieses Typs');
    expect(render(false, 'folder')).toContain('<option value="folder" selected="">Ordner');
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
  it('previews a row with exactly two action icons plus the more button, and the menu bar with all labels', () => {
    const markup = render();
    const preview = markup.slice(markup.indexOf('tree-actions-preview"'), markup.indexOf('</section>'));
    expect(preview).toContain('aria-hidden="true"');
    const row = preview.slice(preview.indexOf('tree-actions-preview-row'), preview.indexOf('context-menu-bar'));
    expect((row.match(/data-action="(?!more)[a-zA-Z]+"/g) ?? []).length).toBe(2);
    expect(row).toContain('data-action="more"');
    expect(row).toContain('web-01');
    const bar = preview.slice(preview.indexOf('context-menu-bar'));
    for (const label of ['SSH verbinden', 'Docker öffnen', 'Bearbeiten…']) expect(bar).toContain(label);
    expect(preview).not.toContain('<button');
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
