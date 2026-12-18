import { readFileSync } from 'node:fs';
import { defineConfig } from 'vitest/config';

const appVersion = (JSON.parse(readFileSync('package.json', 'utf8')) as { version: string }).version;

export default defineConfig({
  define: { __SHELLHERD_LABS__: 'true', __SHELLHERD_VERSION__: JSON.stringify(appVersion) },
  test: {
    include: ['src/**/*.test.ts', 'scripts/**/*.test.mjs', '.claude/skills/run-app/*.test.mjs'],
    setupFiles: ['src/test/setup.ts'],
    // Windows file writes with fsync are slow on busy CI runners; the 5 s default failed tests that are fine locally.
    testTimeout: process.platform === 'win32' ? 15_000 : 5_000,
  },
});
