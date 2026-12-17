// @vitest-environment node
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ColorField, APPEARANCE_PICKER_FALLBACK } from './ColorField';

const base = { idPrefix: 'p', color: '', busy: false, label: 'Farbe', title: 'Farbe wählen', onColor: () => {} };
const render = (extra: object = {}) => renderToStaticMarkup(createElement(ColorField, { ...base, ...extra }));

describe('ColorField', () => {
  it('falls back for the picker, shows the default value and disables reset without colour', () => {
    const html = render();
    expect(html).toContain(`value="${APPEARANCE_PICKER_FALLBACK}"`);
    expect(html).toContain('>Standard</span>');
    expect(html).toMatch(/<button class="secondary-button"[^>]*disabled/);
    expect(html).toContain('aria-label="Farbe"');
    expect(html).toContain('title="Farbe wählen"');
  });
  it('uses a valid colour and enables reset', () => {
    const html = render({ color: '#60a5fa' });
    expect(html).toContain('value="#60a5fa"');
    expect(html).toContain('>#60a5fa</span>');
    expect(html).not.toMatch(/<button class="secondary-button"[^>]*disabled/);
  });
  it('shows an invalid colour as text and falls back in the picker', () => {
    const html = render({ color: 'red' });
    expect(html).toContain('value="#aeb3bc"');
    expect(html).toContain('>red</span>');
  });
  it('links the error when invalid', () => {
    const html = render({ invalid: true });
    expect(html).toContain('aria-invalid="true"');
    expect(html).toContain('aria-describedby="p-color-value p-color-error"');
  });
  it('disables input and reset when busy', () => {
    const html = render({ busy: true, color: '#60a5fa' });
    expect(html.match(/disabled=""/g)).toHaveLength(2);
  });
});
