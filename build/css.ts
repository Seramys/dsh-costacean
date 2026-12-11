/**
 * CSS support for the standalone client bundle.
 *
 * dsh-cost lives outside the pnpm workspace, so it cannot import the host's
 * `packages/client/tsdown.client.ts` preset (that preset resolves packages by
 * globbing the workspace). The two behaviors the bundle actually needs are
 * reproduced here:
 *
 * - `x.module.css` becomes a JS module exporting the hashed class map and
 *   injecting the compiled stylesheet once per plugin.
 * - `x.css` becomes a JS module that injects the compiled stylesheet.
 *
 * Compilation uses lightningcss, the same compiler the host preset uses, so
 * nesting, custom properties and color syntax resolve identically.
 * @module dsh-cost/build/css
 */
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { dirname, resolve, basename } from 'node:path'
import type { TsdownPlugin } from 'tsdown'
import { transform } from 'lightningcss'

const MODULE_PREFIX = '\0dsh-cost-css-module:'
const GLOBAL_PREFIX = '\0dsh-cost-css-global:'
const VIRTUAL_SUFFIX = '.mjs'

/** Emit the style tag once, then export the class map (or nothing). */
function injector(id: string, file: string, css: string, classMap?: Readonly<Record<string, string>>): string {
  // Key the tag on the basename, not the absolute build path: the artifact must
  // not embed the builder's machine layout, and one plugin has at most one
  // stylesheet per file name.
  const tagId = `${id}/${basename(file)}`
  return [
    `const css = ${JSON.stringify(css)};`,
    `const tagId = ${JSON.stringify(tagId)};`,
    'if (typeof document !== \'undefined\' && document.querySelector(\'style[data-plugin-css=\' + JSON.stringify(tagId) + \']\') === null) {',
    '  const tag = document.createElement(\'style\');',
    '  tag.dataset.plugin = "dsh-cost";',
    '  tag.dataset.pluginCss = tagId;',
    '  tag.textContent = css;',
    '  document.head.appendChild(tag);',
    '}',
    classMap === undefined ? 'export {};' : `export default ${JSON.stringify(classMap)};`,
  ].join('\n')
}

/** Compile one stylesheet, hashing local class names for modules. */
async function compile(file: string, cssModules: boolean): Promise<{ code: string; exports?: Record<string, { name: string }> }> {
  const source = await readFile(file)
  return transform({
    filename: file,
    code: source,
    ...(cssModules ? { cssModules: { pattern: '[hash]_[local]' } } : {}),
    minify: true,
  })
}

/**
 * tsdown/rolldown plugin compiling both CSS forms into JS.
 * @param id - plugin id stamped onto the injected style tags.
 * @returns the plugin.
 */
export function cssPlugin(id: string): TsdownPlugin {
  /** Virtual id hash → source path, filled at resolve time. */
  const files = new Map<string, string>()
  /** The hash segment of a virtual id (the source path lives in {@link files}). */
  const hashOf = (virtualId: string, prefix: string): string =>
    virtualId.slice(prefix.length, -VIRTUAL_SUFFIX.length)

  return {
    name: 'dsh-cost-css',
    // The virtual id is hashed, not path-spelled: rolldown may keep a module's
    // virtual id as the chunk name (it reaches the bundle as a `//#region`
    // comment), and the artifact must not embed the builder's absolute paths.
    resolveId(source, importer) {
      if (!source.endsWith('.css')) return null
      const absolute = importer === undefined ? source : resolve(dirname(importer), source)
      const prefix = source.endsWith('.module.css') ? MODULE_PREFIX : GLOBAL_PREFIX
      const virtualId = prefix + createHash('sha1').update(absolute).digest('hex').slice(0, 12) + VIRTUAL_SUFFIX
      files.set(hashOf(virtualId, prefix), absolute)
      return virtualId
    },
    async load(virtualId) {
      const isModule = virtualId.startsWith(MODULE_PREFIX)
      const prefix = isModule ? MODULE_PREFIX : GLOBAL_PREFIX
      if (!virtualId.startsWith(prefix)) return null
      const file = files.get(hashOf(virtualId, prefix))
      if (file === undefined) return null
      const { code, exports } = await compile(file, isModule)
      if (!isModule) return injector(id, file, code.toString())
      // Sorted so the emitted object literal — and therefore the bundle bytes
      // and its revision — are identical across builds; lightningcss does not
      // promise a stable key order. Mirrors the host preset.
      const classMap: Record<string, string> = {}
      for (const [local, entry] of Object.entries(exports ?? {}).sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))) {
        classMap[local] = entry.name
      }
      return injector(id, file, code.toString(), classMap)
    },
  }
}
