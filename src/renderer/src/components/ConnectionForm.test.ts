// @vitest-environment node
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { ConnectionNode } from '../../../shared/vault/types';
import { ConnectionForm } from './ConnectionForm';

const props = { nodes: [], initialParentId: '', busy: false, onSave: async () => true, onCancel: () => {} };
const render = (extra: object = {}) => renderToStaticMarkup(createElement(ConnectionForm, { ...props, protocol: 'ssh', ...extra } as never));

describe('ConnectionForm color', () => {
  it('has no hex text field, only the color picker with an id', () => {
    const html = render();
    expect(html).not.toContain('Farbe (optional, #RRGGBB)');
    expect(html).toMatch(/<input type="color" id="[^"]*-color"/);
  });
  it('shows Standard as the readable value without a color', () => {
    expect(render()).toMatch(/class="connection-color-value" id="[^"]*-color-value">Standard</);
  });
  it('shows the stored hex value next to the picker', () => {
    const connection = { id: 'c', type: 'connection', protocol: 'ssh', name: 'web', host: 'h', port: 22, username: 'u', tags: [], authentication: { method: 'agent' }, forwards: [], color: '#fbbf24' } as unknown as ConnectionNode;
    expect(render({ connection })).toMatch(/class="connection-color-value"[^>]*>#fbbf24</);
  });
});
