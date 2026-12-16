// @vitest-environment node
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { AppearanceFields, APPEARANCE_PICKER_FALLBACK } from './AppearanceFields';

const base = {
  idPrefix: 'x', icons: ['a', 'b'] as const, selected: 'b', color: '', busy: false,
  labels: { icons: 'Symbole', color: 'Farbe', colorTitle: 'Farbe wählen' },
  iconLabel: (icon: string) => `L-${icon}`, renderIcon: (icon: string) => createElement('i', null, icon),
  onIcon: () => {}, onColor: () => {}
};
const render = (extra: object = {}) => renderToStaticMarkup(createElement(AppearanceFields<string>, { ...base, ...extra } as never));

describe('AppearanceFields', () => {
  it('marks the selected icon and ids only the first button', () => {
    const html = render();
    expect(html).toContain('id="x-icon"');
    expect(html.match(/aria-pressed="true"/g)).toHaveLength(1);
    expect(html).toMatch(/title="L-b"[^>]*aria-pressed="true"/);
  });
  it('falls back for the picker and disables reset without colour', () => {
    const html = render();
    expect(html).toContain(`value="${APPEARANCE_PICKER_FALLBACK}"`);
    expect(html).toMatch(/<button class="secondary-button"[^>]*disabled/);
  });
  it('uses a valid colour and links the colour error', () => {
    const html = render({ color: '#60a5fa', error: { field: 'color', message: 'Fehler' } });
    expect(html).toContain('value="#60a5fa"');
    expect(html).toContain('id="x-color-error"');
    expect(html).toContain('x-color-value x-color-error');
  });
  it('shows the default value and the colour input markup without colour', () => {
    const html = render();
    expect(html).toContain('>Standard</span>');
    expect(html).toMatch(/<input type="color" id="x-color"/);
    expect(html).not.toContain('aria-invalid');
  });
  it('flags the colour input invalid on a colour error', () => {
    expect(render({ error: { field: 'color', message: 'Fehler' } })).toContain('aria-invalid="true"');
  });
  it('renders only the icon error for an icon error', () => {
    const html = render({ error: { field: 'icon', message: 'F' } });
    expect(html).toContain('id="x-icon-error"');
    expect(html).not.toContain('x-color-error');
  });
});
