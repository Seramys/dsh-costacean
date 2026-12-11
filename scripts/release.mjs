/**
 * Validate a release, then publish it.
 *
 * Without `--publish` this is the dry run used by CI and by `npm run release`:
 * it checks the version, the tag, the tarball contents and the bundle wrapper,
 * and never touches the registry.
 *
 * With `--publish` it packs once and hands that exact tarball to
 * `npm publish`, so what npm receives is byte-identical to what was verified
 * (no second pack, no `prepack` race).
 *
 * Env:
 *   NODE_AUTH_TOKEN  npm automation token (required for --publish)
 *   GITHUB_REF_NAME  set by Actions; the tag, e.g. v0.1.0
 *
 * Usage:
 *   node scripts/release.mjs                 # dry run
 *   node scripts/release.mjs --publish       # publish to npm
 */
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'

/**
 * Run npm. On Windows npm is a `.cmd` shim, which `execFileSync` cannot spawn
 * without a shell (EINVAL), so the shell form is used there.
 */
function npm(args, options = {}) {
  return execFileSync('npm', args, {
    cwd: root,
    encoding: 'utf8',
    shell: process.platform === 'win32',
    ...options,
  })
}

const publish = process.argv.includes('--publish')
const root = process.cwd()
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))

/** Files a DSH bundle must ship for the CLI to mount it. */
const REQUIRED = [
  'package.json',
  'lib/index.js',
  'lib/client.js',
  'cordis.patch.yml',
  'README.md',
  'README.en.md',
  'LICENSE',
]

const failures = []
const notes = []

function check(label, ok, detail) {
  if (ok) {
    console.log(`PASS  ${label}${detail ? `  ${detail}` : ''}`)
  } else {
    console.log(`FAIL  ${label}${detail ? `  ${detail}` : ''}`)
    failures.push(label)
  }
}

// --- metadata -------------------------------------------------------------

check('package name', pkg.name === 'dsh-costacean', pkg.name)
check('version is a plain semver', /^\d+\.\d+\.\d+$/.test(pkg.version), pkg.version)
check('license declared', pkg.license === 'MIT', pkg.license)
check('dsh.bundle.patch declared', pkg.dsh?.bundle?.patch === './cordis.patch.yml', pkg.dsh?.bundle?.patch)
check('client platform is web', pkg.dsh?.client?.platform === 'web', pkg.dsh?.client?.platform)
check('engines.dsh declared', typeof pkg.engines?.dsh === 'string', pkg.engines?.dsh)
check('no runtime dependencies', !pkg.dependencies || Object.keys(pkg.dependencies).length === 0,
  JSON.stringify(pkg.dependencies ?? {}))

// --- tag ------------------------------------------------------------------

// A branch push also sets GITHUB_REF_NAME, so the tag check keys on the ref
// kind: only a real tag has to equal the package version.
const ref = process.env.GITHUB_REF ?? ''
const refName = process.env.GITHUB_REF_NAME ?? ''
if (ref.startsWith('refs/tags/')) {
  check(`tag ${refName} matches v${pkg.version}`, refName === `v${pkg.version}`, `package ${pkg.version}`)
} else {
  notes.push(`not a tag ref (${ref || 'unset'}); skipping the tag/version equality check`)
}

// --- build artifacts ------------------------------------------------------

// Build here so the packed artifact is always current, then pack with
// `--ignore-scripts`: the prepack hook would build a second time and its
// stdout would corrupt the JSON this script parses.
console.log('\nbuilding ...')
npm(['run', 'build'], { stdio: 'inherit' })
npm(['run', 'build:types'], { stdio: 'inherit' })

for (const file of ['lib/index.js', 'lib/client.js']) {
  check(`${file} exists`, existsSync(join(root, file)), file)
}
if (existsSync(join(root, 'lib/client.js'))) {
  const bundle = readFileSync(join(root, 'lib/client.js'), 'utf8')
  check('client bundle is wrapped in __ModuleLoader__', bundle.slice(0, 400).includes('__ModuleLoader__.load'))
  // rolldown reflows the configured footer (`return module.exports; } });`)
  // onto its own lines, then appends a sourceMappingURL comment. Check the
  // pieces rather than one literal string.
  const tail = bundle.replace(/\/\/# sourceMappingURL=[^\n]*$/, '').trimEnd()
  check('client bundle returns module.exports', bundle.includes('return module.exports;'))
  check('client bundle closes the loader factory', tail.endsWith('});'))
}

// --- pack -----------------------------------------------------------------

// Remove any tarball a previous run left behind, so the publish step can only
// see the one this run produced.
for (const entry of readdirSync(root)) {
  if (entry.startsWith(`${pkg.name}-`) && entry.endsWith('.tgz')) rmSync(join(root, entry), { force: true })
}

console.log('\npacking ...')
const packOut = npm(['pack', '--json', '--ignore-scripts'])
const [packed] = JSON.parse(packOut)
const files = packed.files.map((entry) => entry.path)
const missing = REQUIRED.filter((file) => !files.includes(file))
check('tarball ships every required file', missing.length === 0, missing.length ? missing.join(', ') : `${files.length} files`)
check('tarball stays under 2 MB', packed.size < 2 * 1024 * 1024, `${(packed.size / 1024).toFixed(1)} KiB`)

const tarball = join(root, packed.filename)
check('tarball exists on disk', existsSync(tarball), packed.filename)

// --- publish --------------------------------------------------------------

if (failures.length > 0) {
  console.error(`\n${failures.length} check(s) failed; nothing was published.`)
  process.exit(1)
}

for (const note of notes) console.log(`NOTE  ${note}`)

if (!publish) {
  console.log(`\nDry run OK: ${packed.filename} (${(packed.size / 1024).toFixed(1)} KiB, ${files.length} files).`)
  console.log('Re-run with --publish to send it to npm.')
  process.exit(0)
}

if (!process.env.NODE_AUTH_TOKEN) {
  console.error('\nNODE_AUTH_TOKEN is required to publish.')
  process.exit(1)
}

console.log(`\npublishing ${pkg.name}@${pkg.version} ...`)
try {
  npm(['publish', tarball, '--access', 'public', '--provenance'], {
    stdio: 'inherit',
    env: process.env,
  })
} catch (error) {
  console.error(`\nnpm publish failed: ${error instanceof Error ? error.message : String(error)}`)
  process.exit(1)
}
console.log(`\npublished ${pkg.name}@${pkg.version}`)
