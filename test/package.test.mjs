import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'))

/** Resolve one `files` entry (plain name, directory or `dir/*.ext` glob) on disk. */
function filesEntryExists(entry) {
  const glob = /^(.+)\/\*\.(.+)$/.exec(entry)
  if (glob !== null) {
    const directory = join(ROOT, glob[1])
    return existsSync(directory) && statSync(directory).isDirectory()
  }
  return existsSync(join(ROOT, entry))
}

test('the manifest describes an installable DSH bundle', () => {
  assert.equal(pkg.name, 'dsh-session-tutorial')
  assert.equal(pkg.type, 'module')
  assert.match(pkg.version, /^\d+\.\d+\.\d+$/)
  assert.equal(pkg.dsh?.bundle?.patch, './cordis.patch.yml')
  assert.equal(pkg.dsh?.client?.platform, 'web')
  assert.equal(pkg.exports?.['.'], './index.js')
  assert.equal(pkg.exports?.['./client'], './client.js')
  assert.equal(pkg.exports?.['./icon'], './icon.svg')
  assert.equal(pkg.exports?.['./package.json'], './package.json')

  // The engine range must admit both the 0.3 line it was built on and the
  // 0.4 prerelease line the current desktop host reports.
  assert.match(pkg.engines?.dsh ?? '', />=0\.3\.0-rc\.5/)
  assert.match(pkg.engines?.dsh ?? '', />=0\.4\.0-rc\.1/)
  assert.equal(pkg.engines?.node, '>=22.19.0')

  for (const entry of pkg.files ?? []) {
    assert.ok(filesEntryExists(entry), `files entry exists: ${entry}`)
  }
})

test('the bundle patch inserts the plugin under its package name', () => {
  const patch = readFileSync(join(ROOT, 'cordis.patch.yml'), 'utf8')
  const idMatch = /id:\s*([^\s#]+)/.exec(patch)
  const nameMatch = /name:\s*['"]?([^\s'"]+)['"]?/.exec(patch)
  assert.ok(idMatch !== null, 'patch declares an entry id')
  assert.equal(idMatch[1], pkg.name)
  assert.ok(nameMatch !== null, 'patch declares a module name')
  assert.equal(nameMatch[1], pkg.name)
})

test('locale metadata and its detail document exist', () => {
  for (const language of ['zh', 'en']) {
    const locale = JSON.parse(readFileSync(join(ROOT, 'locale', `${language}.json`), 'utf8'))
    assert.equal(typeof locale.meta?.title, 'string')
    assert.ok(locale.meta.title.length > 0)
    assert.equal(typeof locale.meta?.description, 'string')
    assert.ok(locale.meta.description.length > 0)
    const detail = locale.meta.detail
    assert.equal(typeof detail, 'string')
    assert.ok(existsSync(join(ROOT, detail)), `${language} detail document exists: ${detail}`)
  }
})

test('every module parses and every relative import resolves', () => {
  const modules = ['index.js', 'client.js', 'lib/extract.js', 'lib/store.js', 'scripts/extract-from-log.mjs']
  for (const file of modules) {
    const path = join(ROOT, file)
    assert.ok(existsSync(path), `${file} exists`)
    const checked = spawnSync(process.execPath, ['--check', path], { encoding: 'utf8' })
    assert.equal(checked.status, 0, `${file} parses: ${checked.stderr}`)
    const source = readFileSync(path, 'utf8')
    for (const match of source.matchAll(/from\s+['"](\.[^'"]+)['"]/g)) {
      assert.ok(existsSync(join(dirname(path), match[1])), `${file} imports an existing file: ${match[1]}`)
    }
  }
})
