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
});
