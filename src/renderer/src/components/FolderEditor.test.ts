// @vitest-environment node
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { FolderNode } from '../../../shared/vault/types';
import { FolderEditor } from './FolderEditor';

const folder = { id: 'f', type: 'folder', name: 'Prod', children: [] } as unknown as FolderNode;
const render = () => renderToStaticMarkup(createElement(FolderEditor, {
  folder, busy: false, onSave: async () => true, onDelete: async () => true, onCancel: () => {}
} as never));

describe('FolderEditor', () => {
  it('has neither a disclosure nor tabs', () => {
    const html = render();
    expect(html).not.toContain('<details');
    expect(html).not.toContain('role="tablist"');
  });
  it('puts the delete button first in the action bar', () => {
    const html = render();
    expect(html).toMatch(/class="danger-button"/);
    expect(html.indexOf('Löschen…')).toBeGreaterThan(-1);
    expect(html.indexOf('Löschen…')).toBeLessThan(html.indexOf('Abbrechen'));
  });
  it('does not mention subfolders', () => {
    expect(render()).not.toContain('Unterordner');
  });
  it('shows 20 icon buttons with the default pressed and no colour', () => {
    const html = render();
    expect(html.match(/aria-label="Symbol: /g)).toHaveLength(20);
    expect(html).toMatch(/title="Ordner" aria-pressed="true"/);
    expect(html).toContain('>Standard</span>');
    expect(html).toMatch(/<input type="color" id="[^"]*-color"/);
    expect(html.match(/ id="[^"]*-icon"/g)).toHaveLength(1);
    expect(html).not.toContain('#RRGGBB');
  });
  it('preselects the icon and colour of a styled folder', () => {
    const styled = { ...folder, icon: 'star', color: '#60a5fa' } as unknown as FolderNode;
    const html = renderToStaticMarkup(createElement(FolderEditor, {
      folder: styled, busy: false, onSave: async () => true, onDelete: async () => true
    } as never));
    expect(html).toMatch(/title="Stern" aria-pressed="true"/);
    expect(html).toContain('value="#60a5fa"');
    expect(html).toContain('>#60a5fa</span>');
  });
  it('orders name, appearance and comment', () => {
    const html = render();
    const name = html.indexOf('Ordnername');
    const appearance = html.indexOf('Symbol und Farbe');
    const comment = html.indexOf('Kommentar');
    expect(name).toBeGreaterThan(-1);
    expect(name).toBeLessThan(appearance);
    expect(appearance).toBeLessThan(comment);
  });
});
