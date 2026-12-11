import { describe, expect, it } from 'vitest';
import { changedBarView, changedTabKey } from './connection-changed-view';

describe('connection changed view', () => {
  it('offers the reconnect button only for a changed connection', () => {
    expect(changedBarView('changed', 'connected')).toMatchObject({ titleKey: 'terminal:changed.title', detailKey: 'terminal:changed.detail', reconnect: true });
    expect(changedBarView('held', 'connected')).toMatchObject({ titleKey: 'terminal:changed.heldTitle', detailKey: 'terminal:changed.heldDetail', reconnect: false });
    expect(changedBarView('removed', 'connected')).toMatchObject({ titleKey: 'terminal:changed.removedTitle', reconnect: false });
  });
  it('shows nothing without a state or while not connected', () => {
    expect(changedBarView(undefined, 'connected')).toBeNull();
    expect(changedBarView('changed', 'connecting')).toBeNull();
    expect(changedBarView('held', 'closed')).toBeNull();
    expect(changedBarView('removed', 'error')).toBeNull();
  });
  it('maps the tab marker label per state', () => {
    expect(changedTabKey('changed')).toBe('terminal:changed.tabChanged');
    expect(changedTabKey('held')).toBe('terminal:changed.tabHeld');
    expect(changedTabKey('removed')).toBe('terminal:changed.tabRemoved');
    expect(changedTabKey(undefined)).toBeNull();
  });
});
