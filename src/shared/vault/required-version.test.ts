import { describe, expect, it } from 'vitest';
import { effectiveMinAppVersion, eachConnection, minAppVersionOf, MIN_APP_VERSION_FLOOR, needsNewerApp, requiredAppVersion, VAULT_NEEDS_NEWER_APP } from './required-version';

const conn = (source?: string) => ({ protocol: 'kubernetes', ...(source ? { kubeconfig: { source } } : {}) });
const doc = (...nodes: unknown[]) => ({ nodes });

describe('requiredAppVersion', () => {
  it('is undefined without a match or for a non-object document', () => {
    expect(requiredAppVersion({})).toBeUndefined();
    expect(requiredAppVersion(doc(conn('path'), conn('auto')))).toBeUndefined();
    expect(requiredAppVersion(null)).toBeUndefined();
    expect(requiredAppVersion('x')).toBeUndefined();
  });
  it('maps inline and file kubeconfigs to 0.32.0', () => {
    expect(requiredAppVersion(doc(conn('inline')))).toBe('0.32.0');
    expect(requiredAppVersion(doc(conn('file')))).toBe('0.32.0');
  });
  it('finds connections in nested folders', () => {
    expect(requiredAppVersion(doc({ type: 'folder', children: [{ type: 'folder', children: [conn('inline')] }] }))).toBe('0.32.0');
  });
  it('takes the largest since of injected rules', () => {
    const rules = [{ since: '0.47.0', uses: () => true }, { since: '0.50.1', uses: () => true }, { since: '0.99.0', uses: () => false }];
    expect(requiredAppVersion({}, rules)).toBe('0.50.1');
  });
});

describe('eachConnection', () => {
  it('tolerates malformed input', () => {
    const seen: unknown[] = [];
    eachConnection({ nodes: [null, 3, { type: 'folder', children: 'x' }, conn()] }, node => seen.push(node));
    expect(seen).toHaveLength(1);
    expect(() => eachConnection(undefined, () => {})).not.toThrow();
  });
});

describe('effectiveMinAppVersion', () => {
  it('drops values at or below the floor', () => {
    expect(MIN_APP_VERSION_FLOOR).toBe('0.46.0');
    expect(effectiveMinAppVersion(undefined)).toBeUndefined();
    expect(effectiveMinAppVersion('0.32.0')).toBeUndefined();
    expect(effectiveMinAppVersion('0.46.0')).toBeUndefined();
    expect(effectiveMinAppVersion('0.46.1')).toBe('0.46.1');
    expect(effectiveMinAppVersion('0.47.0')).toBe('0.47.0');
  });
});

describe('minAppVersionOf and needsNewerApp', () => {
  it('reads only an own valid version', () => {
    expect(minAppVersionOf({ minAppVersion: '0.47.0' })).toBe('0.47.0');
    expect(minAppVersionOf({ minAppVersion: 47 })).toBeUndefined();
    expect(minAppVersionOf({ minAppVersion: 'abc' })).toBeUndefined();
    expect(minAppVersionOf(Object.create({ minAppVersion: '0.47.0' }))).toBeUndefined();
    expect(minAppVersionOf(null)).toBeUndefined();
    expect(minAppVersionOf('0.47.0')).toBeUndefined();
  });
  it('compares against the given app version', () => {
    expect(needsNewerApp(undefined, '0.46.0')).toBe(false);
    expect(needsNewerApp('0.46.0', '0.46.0')).toBe(false);
    expect(needsNewerApp('0.47.0', '0.46.0')).toBe(true);
  });
  it('exposes the error code', () => { expect(VAULT_NEEDS_NEWER_APP).toBe('core.vaultNeedsNewerApp'); });
});
