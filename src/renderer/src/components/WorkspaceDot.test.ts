// @vitest-environment node
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { WorkspaceDot } from './WorkspaceDot';

const render = (props: { color?: string; reserve?: boolean }) => renderToStaticMarkup(createElement(WorkspaceDot, props));

describe('WorkspaceDot', () => {
  it('paints a valid colour via currentColor style', () => {
    expect(render({ color: '#60a5fa' })).toBe('<span class="workspace-dot" aria-hidden="true" style="color:#60a5fa"></span>');
  });
  it.each([undefined, '', 'red', '#60a5f'])('keeps an invisible placeholder for %s', color => {
    const html = render({ color });
    expect(html).toBe('<span class="workspace-dot is-empty" aria-hidden="true"></span>');
    expect(html).not.toContain('style');
  });
  it('renders nothing without colour when reserve is false', () => {
    expect(render({ reserve: false })).toBe('');
  });
});
