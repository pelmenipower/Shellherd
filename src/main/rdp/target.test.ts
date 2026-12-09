import { describe, expect, it } from 'vitest';
import type { ConnectionNode } from '../../shared/vault/types';
import { rdpTarget } from './target';

const rdp = (overrides: Partial<ConnectionNode> = {}): ConnectionNode => ({ id: 'd', type: 'connection', protocol: 'rdp', name: 'Desktop',
  host: 'example.test', port: 3389, rdp: { clipboard: true }, tags: [], ...overrides } as ConnectionNode);

describe('rdpTarget', () => {
  it('resolves an enabled RDP connection', () => {
    expect(rdpTarget(rdp())).toMatchObject({ host: 'example.test', port: 3389, clipboard: true });
  });
  it('refuses a disabled connection', () => {
    expect(() => rdpTarget(rdp({ disabled: true }))).toThrow(expect.objectContaining({ code: 'core.connectionDisabled' }));
  });
  it('keeps the existing errors for missing or incomplete connections', () => {
    expect(() => rdpTarget(undefined)).toThrow(expect.objectContaining({ code: 'core.rdpNotFound' }));
    expect(() => rdpTarget(rdp({ host: ' ' }))).toThrow(expect.objectContaining({ code: 'core.rdpHostMissing' }));
  });
});
