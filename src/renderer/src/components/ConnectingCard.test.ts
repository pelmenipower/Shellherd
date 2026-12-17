// @vitest-environment node
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ConnectingCard } from './ConnectingCard';

const render = (steps: readonly ('reach' | 'hostkey' | 'auth' | 'shell')[]) => renderToStaticMarkup(createElement(ConnectingCard,
  { name: 'PowerShell', address: 'lokal', steps, marks: [], startedAt: 0, active: false, ticking: false, onCancel: () => {} }));

describe('ConnectingCard', () => {
  it('lists the steps of an SSH connection', () => {
    const html = render(['reach', 'hostkey', 'auth', 'shell']);
    expect(html).toContain('class="connect-steps"');
    expect(html).toContain('Server erreichen');
  });
  it('shows no step list for a local shell with a single step', () => {
    const html = render(['shell']);
    expect(html).not.toContain('class="connect-steps"');
    expect(html).not.toContain('Shell öffnen');
    expect(html).toContain('Verbinde mit PowerShell');
  });
});
