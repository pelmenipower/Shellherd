// @vitest-environment node
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { CONNECTION_ICONS, FOLDER_ICONS } from '../../../shared/vault/appearance';
import { FolderIcon, folderIconLabel } from './FolderIcon';

const render = (props: Parameters<typeof FolderIcon>[0]) => renderToStaticMarkup(createElement(FolderIcon, props));

describe('FOLDER_ICONS', () => {
  it('has 20 unique entries, starts with folder and contains every connection icon', () => {
    expect(FOLDER_ICONS).toHaveLength(20);
    expect(new Set(FOLDER_ICONS).size).toBe(20);
    expect(FOLDER_ICONS[0]).toBe('folder');
    for (const icon of CONNECTION_ICONS) expect(FOLDER_ICONS).toContain(icon);
  });
});

describe('FolderIcon', () => {
  it.each(FOLDER_ICONS)('renders %s with a path and a label', (icon) => {
    const html = render({ icon });
    expect(html).toContain(`data-icon="${icon}"`);
    expect(html).toMatch(/<path d="[^"]+"/);
    const label = folderIconLabel(icon);
    expect(label).not.toBe('');
    expect(label).not.toBe(`app:icons.${icon}`);
  });
  it('defaults to the folder icon', () => expect(render({})).toContain('data-icon="folder"'));
  it('applies only valid hex colours', () => {
    expect(render({ color: '#60a5fa' })).toContain('style="color:#60a5fa"');
    expect(render({ color: 'red' })).not.toContain('style');
    expect(render({ color: undefined })).not.toContain('style');
  });
});
