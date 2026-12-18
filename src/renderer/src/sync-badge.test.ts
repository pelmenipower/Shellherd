import { describe, expect, it } from 'vitest';
import type { SyncAttentionReason, SyncPhase } from '../../shared/sync-status';
import { syncBadgeView, showSyncBadge } from './sync-badge';

const server = (phase: SyncPhase, extra: { reason?: SyncAttentionReason; reasonParams?: { version: string }; syncedAt?: number } = {}) => ({ mode: 'server' as const, serverUrl: 'https://s.example/', phase, ...extra });

describe('syncBadgeView', () => {
  it('maps every phase to a literal text key and tone', () => {
    expect(syncBadgeView(server('idle'))).toEqual({ textKey: 'syncLab:chip.idle', tone: 'muted' });
    expect(syncBadgeView(server('syncing'))).toEqual({ textKey: 'syncLab:chip.syncing', tone: 'warn' });
    expect(syncBadgeView(server('offline'))).toEqual({ textKey: 'syncLab:chip.offline', tone: 'warn' });
    expect(syncBadgeView(server('conflict'))).toEqual({ textKey: 'syncLab:chip.conflict', tone: 'danger' });
  });
  it('titles "synced" with the time only when one is known', () => {
    expect(syncBadgeView(server('synced', { syncedAt: 5 }))).toEqual({ textKey: 'syncLab:chip.synced', titleKey: 'syncLab:chip.syncedTitle', tone: 'ok' });
    expect(syncBadgeView(server('synced'))).toEqual({ textKey: 'syncLab:chip.synced', tone: 'ok' });
  });
  it('uses the reason as the title of "attention"', () => {
    expect(syncBadgeView(server('attention', { reason: 'notEnrolled' }))).toEqual({ textKey: 'syncLab:chip.attention', titleKey: 'syncLab:chip.reasonNotEnrolled', tone: 'danger' });
    expect(syncBadgeView(server('attention', { reason: 'review' }))).toMatchObject({ titleKey: 'syncLab:chip.reasonReview' });
    expect(syncBadgeView(server('attention', { reason: 'certificateChanged' }))).toMatchObject({ titleKey: 'syncLab:errors.certificateChanged' });
    expect(syncBadgeView(server('attention', { reason: 'syncInteractive' }))).toMatchObject({ titleKey: 'syncLab:errors.syncInteractive' });
    expect(syncBadgeView(server('attention', { reason: 'authentication' }))).toMatchObject({ titleKey: 'syncLab:errors.authentication' });
    expect(syncBadgeView(server('attention'))).toEqual({ textKey: 'syncLab:chip.attention', tone: 'danger' });
  });
  it('passes the version of a too-old reason as title params', () => {
    expect(syncBadgeView(server('attention', { reason: 'syncClientTooOld', reasonParams: { version: '99.0.0' } }))).toEqual({ textKey: 'syncLab:chip.attention', titleKey: 'syncLab:errors.syncClientTooOld', titleParams: { version: '99.0.0' }, tone: 'danger' });
    expect(syncBadgeView(server('attention', { reason: 'syncAppTooOld' }))).not.toHaveProperty('titleParams');
    expect(syncBadgeView(server('attention', { reasonParams: { version: '1.0.0' } }))).not.toHaveProperty('titleParams');
  });
  it('has no view for a local vault', () => {
    expect(syncBadgeView({ mode: 'local' })).toBeUndefined();
  });
});

describe('showSyncBadge', () => {
  it('shows the chip only with beta, availability and a server vault', () => {
    const vault = server('synced');
    expect(showSyncBadge({ beta: true, available: true, intervalMinutes: 5, vault })).toBe(true);
    expect(showSyncBadge({ beta: false, available: true, intervalMinutes: 5, vault })).toBe(false);
    expect(showSyncBadge({ beta: true, available: false, intervalMinutes: 5, vault })).toBe(false);
    expect(showSyncBadge({ beta: true, available: true, intervalMinutes: 5, vault: { mode: 'local' } })).toBe(false);
    expect(showSyncBadge({ beta: true, available: true, intervalMinutes: 5 })).toBe(false);
    expect(showSyncBadge(null)).toBe(false);
  });
});
