// @vitest-environment node
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { barStep, clampMenuPosition, ContextMenu, swallowContextMenu,type ContextMenuEntry } from './ContextMenu';

const render = (entries: ContextMenuEntry[]) => renderToStaticMarkup(createElement(ContextMenu, { x: 0, y: 0, label: 'Menü', entries, onClose: () => {} }));

describe('barStep', () => {
  it('moves right and left and wraps at both ends', () => {
    expect(barStep('ArrowRight', 0, 3)).toBe(1);
    expect(barStep('ArrowRight', 2, 3)).toBe(0);
    expect(barStep('ArrowLeft', 1, 3)).toBe(0);
    expect(barStep('ArrowLeft', 0, 3)).toBe(2);
  });
});

describe('swallowContextMenu', () => {
  it('prevents the default and stops propagation exactly once each', () => {
    const event = { preventDefault: vi.fn(), stopPropagation: vi.fn() };
    swallowContextMenu(event);
    expect(event.preventDefault).toHaveBeenCalledTimes(1);
    expect(event.stopPropagation).toHaveBeenCalledTimes(1);
  });
});

describe('ContextMenu markup', () => {
  it('renders a title with role presentation and hint', () => {
    const markup = render([{ kind: 'title', label: 'web-01', hint: 'SSH' }]);
    expect(markup).toContain('<div class="context-menu-title" role="presentation"><span>web-01</span><small>SSH</small></div>');
  });
  it('renders a title without hint', () => {
    expect(render([{ kind: 'title', label: 'web-01' }])).not.toContain('<small>');
  });
  it('renders bar items as menuitems; blocked ones are aria-disabled, not disabled, and carry the reason', () => {
    const markup = render([{ kind: 'bar', items: [
      { label: 'Verbinden', icon: createElement('i'), onSelect: () => {} },
      { label: 'SFTP', icon: createElement('i'), onSelect: () => {}, blocked: 'Host deaktiviert' },
    ] }]);
    expect(markup).toContain('class="context-menu-bar" role="presentation"');
    expect(markup.match(/class="context-menu-bar-item"/g)).toHaveLength(2);
    expect(markup).toContain('title="Verbinden"');
    expect(markup).toContain('aria-disabled="true"');
    expect(markup).toContain('title="Host deaktiviert"');
    expect(markup).not.toContain('disabled=""');
  });
  it('keeps the existing item, heading and separator output', () => {
    const markup = render([
      { kind: 'heading', label: 'Dienste' },
      { kind: 'item', label: 'Öffnen', hint: 'F2', onSelect: () => {} },
      { kind: 'item', label: 'Aus', disabled: true, onSelect: () => {} },
      { kind: 'separator' },
    ]);
    expect(markup).toContain('<div class="context-menu-heading" role="presentation">Dienste</div>');
    expect(markup).toContain('<span>Öffnen</span><small>F2</small>');
    expect(markup).toContain('disabled=""');
    expect(markup).toContain('class="context-menu-separator" role="separator"');
  });
});

describe('clampMenuPosition', () => {
  it('keeps the requested corner when the menu fits', () => {
    expect(clampMenuPosition(100, 120, 200, 200, 1000, 800)).toEqual({ left: 100, top: 120 });
  });

  it('moves a menu that would leave the bottom edge back inside by 4 px', () => {
    // 200 px menu, 300 px viewport, requested y 250: bottom edge would be at 450
    expect(clampMenuPosition(10, 250, 200, 200, 1000, 300)).toEqual({ left: 10, top: 96 });
  });

  it('re-clamps after the menu grew, as when the access reasons arrive', () => {
    expect(clampMenuPosition(10, 250, 200, 280, 1000, 300)).toEqual({ left: 10, top: 16 });
  });

  it('never goes above or left of the 4 px margin', () => {
    expect(clampMenuPosition(-20, -20, 200, 200, 1000, 800)).toEqual({ left: 4, top: 4 });
  });
});
