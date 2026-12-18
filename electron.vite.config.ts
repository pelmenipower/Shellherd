import {
  defineConfig,
  externalizeDepsPlugin,
} from 'electron-vite';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { contentSecurityPolicy } from './src/renderer/csp';

// Release builds (SHELLHERD_RELEASE=1) drop the labs and the media window entries (B4).
const labs = process.env.SHELLHERD_RELEASE !== '1';

// Same number as package.json, defined for every bundle (shared code runs in main, preload and renderer).
const appVersion = (JSON.parse(readFileSync(resolve('package.json'), 'utf8')) as { version: string }).version;
const versionDefine = { __SHELLHERD_VERSION__: JSON.stringify(appVersion) };

let cspMode: 'development' | 'production' = 'production';

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin()],
    define: { __SHELLHERD_LABS__: JSON.stringify(labs), ...versionDefine },
  },

  preload: {
    plugins: [externalizeDepsPlugin()],
    define: versionDefine,
    build: {
      rollupOptions: {
        input: {
          index: resolve('src/preload/index.ts'),
          ...(labs ? { 'remote-media': resolve('src/preload/remote-media.ts') } : {}),
        },
        output: {
          format: 'cjs',
          entryFileNames: '[name].cjs',
        },
      },
    },
  },

  renderer: {
    define: versionDefine,
    build: {
      rollupOptions: {
        input: {
          index: resolve('src/renderer/index.html'),
          ...(labs ? { 'remote-media': resolve('src/renderer/remote-media.html') } : {}),
        },
      },
    },
    plugins: [
      react(),
      {
        name: 'shellherd-csp',
        configResolved(c) { cspMode = c.command === 'serve' ? 'development' : 'production'; },
        transformIndexHtml: (_html, ctx) => [{
          tag: 'meta',
          attrs: { 'http-equiv': 'Content-Security-Policy', content: contentSecurityPolicy(cspMode, ctx.filename.endsWith('remote-media.html') ? 'remoteMedia' : 'main') },
          injectTo: 'head-prepend',
        }],
      },
    ],
  },
});