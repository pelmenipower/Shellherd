import { describe, expect, it } from 'vitest';
import { VIEW_KINDS, viewKindOf } from './view-kind';
import type { TabConnection } from './windows';

const base = { id: 'c', name: 'c', protocol: 'ssh', address: 'h' } as const;
const of = (patch: Partial<TabConnection>) => viewKindOf({ ...base, ...patch } as TabConnection);

describe('viewKindOf', () => {
  it('lists the kinds in a fixed order', () => {
    expect(VIEW_KINDS).toEqual(['terminal', 'files', 'containers', 'kubernetes', 'rdp']);
  });
  it('welcome has no kind', () => expect(of({ view: 'welcome' })).toBeNull());
  it('file view and sftp connection are files', () => {
    expect(of({ view: 'files' })).toBe('files');
    expect(of({ protocol: 'sftp' })).toBe('files');
  });
  it('container view of a local computer is containers (view before protocol)', () => {
    expect(of({ protocol: 'cmd', view: 'containers' })).toBe('containers');
  });
  it('container shell is containers', () => {
    expect(of({ target: { kind: 'container' } as never })).toBe('containers');
  });
  it('pod shell and cluster are kubernetes', () => {
    expect(of({ kube: { kind: 'shell' } as never })).toBe('kubernetes');
    expect(of({ protocol: 'kubernetes' })).toBe('kubernetes');
  });
  it('rdp is rdp', () => expect(of({ protocol: 'rdp' })).toBe('rdp'));
  it('ssh, local shells and aicli are terminals', () => {
    for (const protocol of ['ssh', 'powershell', 'cmd', 'bash', 'zsh', 'fish', 'aicli'] as const) expect(of({ protocol })).toBe('terminal');
  });
});
