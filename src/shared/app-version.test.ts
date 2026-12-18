import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { APP_VERSION } from './app-version';
import { isVersion } from './version-compare.mjs';

describe('APP_VERSION', () => {
  it('is the version of package.json', () => {
    const { version } = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string };
    expect(APP_VERSION).toBe(version);
    expect(isVersion(APP_VERSION)).toBe(true);
  });
});
