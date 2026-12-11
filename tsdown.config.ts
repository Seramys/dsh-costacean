/**
 * Build for the standalone dsh-costacean plugin package.
 *
 * Two artifacts, two worlds:
 * - `src/index.ts` → `lib/index.js`: the host half, an ordinary Node ESM module.
 * - `src/client/index.ts` → `lib/client.js`: the browser half, wrapped in the
 *   host's `window.__ModuleLoader__.load({ id, factory })` closure so the web
 *   shell can register it as a dynamic bundle.
 *
 * dsh-costacean is outside the pnpm workspace, so the root workspace build never
 * sees it; this file is run from the package (`npx tsdown`).
 */
import { defineConfig } from 'tsdown'
import { cssPlugin } from './build/css.ts'

/** Plugin id: the module-loader registration key and the patch row id. */
const ID = 'dsh-costacean'

/**
 * Specifiers that must stay `require(...)` in the browser bundle. Only two are
 * imported today (`react`, `react/jsx-runtime`); the rest are listed because
 * they are shell module-table entries a future client change may import, and
 * inlining any of them would duplicate a host singleton. Anything not listed
 * here is inlined (CSS, JSON, the plugin's own modules).
 */
const CLIENT_EXTERNALS = [
  'react',
  'react/jsx-runtime',
  'react-dom',
  'react-dom/client',
  '@deepseek-ai/cordis',
  '@deepseek-ai/dsh-client-ui-slots',
  '@deepseek-ai/dsh-client-ui-primitives',
  '@deepseek-ai/dsh-client-runtime/client',
]

const HOST_EXTERNALS = [/^@deepseek-ai\//, /^node:/]

export default defineConfig([
  {
    name: `${ID}/host`,
    entry: { index: 'src/index.ts' },
    outDir: 'lib',
    format: ['esm'],
    platform: 'node',
    target: 'es2024',
    dts: false,
    clean: false,
    sourcemap: true,
    fixedExtension: false,
    deps: { neverBundle: HOST_EXTERNALS },
    outputOptions: { entryFileNames: 'index.js' },
  },
  {
    name: `${ID}/client`,
    entry: { client: 'src/client/index.ts' },
    outDir: 'lib',
    // CJS factory body: the module loader's `require` is synchronous.
    format: ['cjs'],
    platform: 'browser',
    target: 'es2022',
    dts: false,
    clean: false,
    sourcemap: true,
    deps: { neverBundle: CLIENT_EXTERNALS },
    plugins: [cssPlugin(ID)],
    outputOptions: {
      entryFileNames: 'client.js',
      banner: `window.__ModuleLoader__.load({ id: ${JSON.stringify(ID)}, factory: (require) => {`,
      footer: 'return module.exports; } });',
      intro: 'var module = { exports: {} }; var exports = module.exports;',
    },
  },
])
