import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { makeRoutes } from '../index.js'
import { TutorialStore } from '../lib/store.js'

/** A synthetic session log with one command step. */
function sampleEvents() {
  let seq = 0
  const push = (type, data) => ({ type, seq: seq++, time: 1_700_000_000_000 + seq * 1000, data })
  return [
    push('turn/start', { turn: 1 }),
    push('user/message', { role: 'user', id: 'u1', source: { kind: 'user' }, content: [{ type: 'text', text: '把 markdown 转成 HTML' }] }),
    push('tool/call', { turn: 1, step: 1, callId: 'c1', name: 'pwsh', arguments: JSON.stringify({ description: '跑测试', command: 'npm test' }) }),
    push('tool/result', { turn: 1, step: 1, message: { role: 'tool', toolCallId: 'c1', source: { kind: 'tool', callId: 'c1' }, content: [{ type: 'text', text: 'ok\n[exit code: 0]' }], isError: false } }),
    push('assistant/message', { turn: 1, step: 2, message: { role: 'assistant', id: 'a1', source: { kind: 'model', provider: 'p', model: 'm' }, content: [{ type: 'text', text: '完成了。' }] } }),
    push('turn/end', { turn: 1, reason: { kind: 'completed' } }),
  ]
}

function fakeRequest({ method = 'GET', url = '/', body } = {}) {
  const chunks = body === undefined ? [] : [Buffer.from(JSON.stringify(body), 'utf8')]
  return {
    method,
    url,
    async *[Symbol.asyncIterator]() {
      for (const chunk of chunks) yield chunk
    },
  }
}

function fakeResponse() {
  return {
    statusCode: 0,
    headers: {},
    body: '',
    writeHead(code, headers) {
      this.statusCode = code
      this.headers = headers
    },
    end(text) {
      this.body = text
    },
  }
}

const owner = { principal: { kind: 'owner' } }
const stranger = { principal: { kind: 'guest' } }

function routeOf(routes, path) {
  const route = routes.find((entry) => entry.path === `/api/session-tutorial${path}`)
  assert.ok(route !== undefined, `route ${path} is registered`)
  return route
}

async function call(routes, path, { method = 'GET', url, body, peer = owner } = {}) {
  const route = routeOf(routes, path)
  const res = fakeResponse()
  await route.handler(fakeRequest({ method, url: url ?? `/api/session-tutorial${path}`, body }), res, peer)
  return { status: res.statusCode, json: res.body === '' ? undefined : JSON.parse(res.body) }
}

test('routes serve the draft, library and export flow behind an owner principal', async () => {
  const home = await mkdtemp(join(tmpdir(), 'dsh-tutorial-routes-'))
  try {
    const store = new TutorialStore(home)
    const sessionQuery = {
      async listSessions() {
        return [
          { header: { id: 'session-a', createdAt: 1_700_000_000_000, cwd: 'F:/work/demo' }, live: true, persisted: true },
          { header: { id: 'session-b', createdAt: 1_700_000_000_000, cwd: 'F:/work/demo', delegationDepth: 1 }, live: false, persisted: true },
        ]
      },
      async readTitleSnapshots(ids) {
        return ids.map((id) => ({ sessionId: id, status: 'fulfilled', value: { session: { id }, title: { title: '演示会话' } } }))
      },
      async readSession(id) {
        return { session: { id, createdAt: 1_700_000_000_000, cwd: 'F:/work/demo' }, inheritedEventCount: 0, events: sampleEvents() }
      },
    }
    const ctx = { sessionQuery }
    const routes = makeRoutes(ctx, store)

    const health = await call(routes, '/health')
    assert.equal(health.status, 200)
    assert.equal(health.json.ok, true)
    assert.equal(health.json.name, 'dsh-session-tutorial')

    const sessions = await call(routes, '/sessions')
    assert.equal(sessions.status, 200)
    assert.equal(sessions.json.sessions.length, 1, 'subagent sessions are filtered out')
    assert.equal(sessions.json.sessions[0].title, '演示会话')

    const draft = await call(routes, '/draft', { method: 'POST', body: { sessionId: 'session-a' } })
    assert.equal(draft.status, 200)
    assert.equal(draft.json.draft.sessionId, 'session-a')
    assert.equal(draft.json.draft.stats.steps, 1)
    assert.match(draft.json.markdown, /npm test/)

    const saved = await call(routes, '/save', { method: 'POST', body: { draft: draft.json.draft } })
    assert.equal(saved.status, 200)
    assert.match(saved.json.id, /^tut-/)
    const id = saved.json.id

    const list = await call(routes, '/tutorials')
    assert.equal(list.json.tutorials.length, 1)
    assert.equal(list.json.tutorials[0].id, id)

    const one = await call(routes, '/tutorial', { url: `/api/session-tutorial/tutorial?id=${id}` })
    assert.equal(one.status, 200)
    assert.equal(one.json.tutorial.id, id)
    assert.match(one.json.markdown, /证据/)

    const exported = await call(routes, '/export', { method: 'POST', body: { id, format: 'md' } })
    assert.equal(exported.status, 200)
    assert.ok(exported.json.path.endsWith(`${id}.md`))
    const text = await readFile(exported.json.path, 'utf8')
    assert.match(text, /npm test/)

    const removed = await call(routes, '/tutorial', { method: 'DELETE', url: `/api/session-tutorial/tutorial?id=${id}` })
    assert.equal(removed.json.removed, true)
    assert.equal((await call(routes, '/tutorials')).json.tutorials.length, 0)
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})

test('routes refuse a non-owner principal', async () => {
  const home = await mkdtemp(join(tmpdir(), 'dsh-tutorial-routes-'))
  try {
    const store = new TutorialStore(home)
    const routes = makeRoutes({ sessionQuery: {} }, store)
    const denied = await call(routes, '/health', { peer: stranger })
    assert.equal(denied.status, 403)
    assert.equal(denied.json.ok, false)
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})

test('routes refuse an unauthenticated request without a peer', async () => {
  const home = await mkdtemp(join(tmpdir(), 'dsh-tutorial-routes-'))
  try {
    const store = new TutorialStore(home)
    const routes = makeRoutes({ sessionQuery: {} }, store)
    const route = routeOf(routes, '/health')
    const res = fakeResponse()
    await route.handler(fakeRequest(), res)
    assert.equal(res.statusCode, 403)
    assert.equal(JSON.parse(res.body).ok, false)
    assert.equal(res.headers['content-type'], 'application/json; charset=utf-8')
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})

test('a failed draft read answers 500 with a readable error', async () => {
  const home = await mkdtemp(join(tmpdir(), 'dsh-tutorial-routes-'))
  try {
    const store = new TutorialStore(home)
    const routes = makeRoutes({
      sessionQuery: {
        async readSession() {
          throw new Error('session not found')
        },
      },
    }, store)
    const failed = await call(routes, '/draft', { method: 'POST', body: { sessionId: 'session-missing' } })
    assert.equal(failed.status, 500)
    assert.equal(failed.json.ok, false)
    assert.match(failed.json.error, /session not found/)
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})

test('/save rejects a malformed draft with 400 and keeps the library clean', async () => {
  const home = await mkdtemp(join(tmpdir(), 'dsh-tutorial-routes-'))
  try {
    const store = new TutorialStore(home)
    const routes = makeRoutes({ sessionQuery: {} }, store)
    const nullChapter = await call(routes, '/save', { method: 'POST', body: { draft: { title: 'x', chapters: [null] } } })
    assert.equal(nullChapter.status, 400)
    assert.equal(nullChapter.json.ok, false)
    const noChecks = await call(routes, '/save', { method: 'POST', body: { draft: { title: 'x', chapters: [], sources: [] } } })
    assert.equal(noChecks.status, 400)
    assert.equal((await call(routes, '/tutorials')).json.tutorials.length, 0, 'nothing malformed was saved')
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})

test('a malformed record already on disk still reads without a 500', async () => {
  const home = await mkdtemp(join(tmpdir(), 'dsh-tutorial-routes-'))
  try {
    const store = new TutorialStore(home)
    // Simulate a legacy/corrupt record written before the stricter validation.
    const saved = await store.save({ title: 'legacy', sessionId: 's', chapters: [null], stats: {} })
    const routes = makeRoutes({ sessionQuery: {} }, store)
    const one = await call(routes, '/tutorial', { url: `/api/session-tutorial/tutorial?id=${saved.id}` })
    assert.equal(one.status, 200)
    assert.equal(typeof one.json.markdown, 'string')
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})
