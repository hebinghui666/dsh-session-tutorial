import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'

const CLIENT_PATH = join(dirname(fileURLToPath(import.meta.url)), '..', 'client.js')

/** Minimal React stand-in: enough for the lightweight components the client defines. */
function fakeReact() {
  return {
    createElement(type, props, ...children) {
      return { type, props, children }
    },
    useState(initial) {
      return [typeof initial === 'function' ? initial() : initial, () => {}]
    },
    useEffect() {},
    useRef(initial) {
      return { current: initial }
    },
    useCallback(fn) {
      return fn
    },
    useSyncExternalStore(_subscribe, getSnapshot) {
      return getSnapshot()
    },
  }
}

/** Evaluate client.js the way the DSH web client does: one module-loader call. */
function loadClientModule() {
  const calls = []
  const window = {
    __ModuleLoader__: {
      load(definition) {
        calls.push(definition)
      },
    },
  }
  const source = readFileSync(CLIENT_PATH, 'utf8')
  vm.runInNewContext(source, { window, console, AbortSignal }, { filename: 'client.js' })
  assert.equal(calls.length, 1, 'client.js registers exactly one module')
  return calls[0]
}

test('the browser half loads through the DSH module loader and registers three slots', () => {
  const definition = loadClientModule()
  assert.equal(definition.id, 'dsh-session-tutorial')
  assert.equal(typeof definition.factory, 'function')

  const module = definition.factory((name) => {
    assert.equal(name, 'react')
    return fakeReact()
  })
  // Copy out of the vm realm: strict deepEqual compares prototypes, and the
  // array literal inside client.js carries the sandbox's Array.prototype.
  assert.deepEqual([...module.inject], ['slots', 'locale', 'layout'])

  const locales = []
  const entries = []
  const ctx = {
    locale: {
      register(namespace, dictionaries) {
        locales.push({ namespace, dictionaries })
      },
      bind() {
        return (key) => key
      },
    },
    slots: {
      inject(name, callback) {
        assert.equal(typeof name, 'string')
        return callback()
      },
      register(options, component) {
        entries.push({ options, component })
        return () => {}
      },
    },
    layout: { selectPanel() {} },
  }
  module.apply(ctx)

  assert.equal(locales.length, 1)
  assert.equal(locales[0].namespace, 'session-tutorial')
  const { zh, en } = locales[0].dictionaries
  assert.ok(Object.keys(zh).length > 0)
  assert.deepEqual(Object.keys(zh).sort(), Object.keys(en).sort(), 'zh and en dictionaries must cover the same keys')

  assert.deepEqual(entries.map((entry) => entry.options.name).sort(), [
    'conversation.session.header.actions',
    'main',
    'sidebar.panellist',
  ])
  for (const entry of entries) {
    assert.equal(typeof entry.component, 'function', `${entry.options.name} registers a component`)
    const injected = typeof entry.options.inject === 'function' ? entry.options.inject() : {}
    assert.equal(typeof injected.tr, 'function')
    if (typeof entry.options.label === 'function') {
      assert.equal(typeof entry.options.label(), 'string')
      assert.ok(entry.options.label().length > 0)
    }
  }

  const sidebar = entries.find((entry) => entry.options.name === 'sidebar.panellist')
  assert.equal(sidebar.options.id, 'session-tutorial')
  assert.equal(sidebar.options.order, 46)
  const main = entries.find((entry) => entry.options.name === 'main')
  assert.equal(main.options.key, 'session-tutorial')
  const header = entries.find((entry) => entry.options.name === 'conversation.session.header.actions')
  assert.equal(header.options.id, 'session-tutorial')

  // The two lightweight components render with the React stand-in; StudioPanel
  // needs a real hook runtime, so it is only checked for shape above.
  const glyphElement = sidebar.component({ size: 16 })
  assert.equal(typeof glyphElement.type, 'function')
  const svg = glyphElement.type(glyphElement.props)
  assert.equal(svg.type, 'svg')

  const button = header.component({ sessionId: 'session-a', tr: (key) => key })
  assert.equal(button.type, 'button')
})

test('delete is a two-step confirm and confirmDelete is no longer a dead key', () => {
  // The React stand-in cannot drive SavedList's interactive state, so this is a
  // source-level guard: the confirm label must be rendered and removal must go
  // through the two-step helper rather than firing on the first click.
  const source = readFileSync(CLIENT_PATH, 'utf8')
  assert.ok(source.includes("tr('confirmDelete')"), 'confirmDelete is rendered in the UI')
  assert.ok(source.includes('askRemove'), 'removal goes through a two-step confirm helper')
})
