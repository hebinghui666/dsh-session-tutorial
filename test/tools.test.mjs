import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { apply } from '../index.js'

function sampleEvents() {
  let seq = 0
  const push = (type, data) => ({ type, seq: seq++, time: 1_700_000_000_000 + seq * 1000, data })
  return [
    push('turn/start', { turn: 1 }),
    push('user/message', { role: 'user', id: 'u1', source: { kind: 'user' }, content: [{ type: 'text', text: '演示' }] }),
    push('tool/call', { turn: 1, step: 1, callId: 'c1', name: 'pwsh', arguments: JSON.stringify({ command: 'npm test' }) }),
    push('tool/result', { turn: 1, step: 1, message: { role: 'tool', toolCallId: 'c1', source: { kind: 'tool', callId: 'c1' }, content: [{ type: 'text', text: '[exit code: 0]' }], isError: false } }),
    push('turn/end', { turn: 1, reason: { kind: 'completed' } }),
  ]
}

test('apply registers three tools whose outputs match their schemas', async () => {
  const home = await mkdtemp(join(tmpdir(), 'dsh-tutorial-tools-'))
  const previous = process.env.DSH_HOME
  process.env.DSH_HOME = home
  try {
    const tools = []
    const routes = []
    const ctx = {
      sessionQuery: {
        async readSession(id) {
          return { session: { id, createdAt: 1_700_000_000_000, cwd: 'F:/work/demo' }, inheritedEventCount: 0, events: sampleEvents() }
        },
      },
      webServer: {
        register(route) {
          routes.push(route)
          return () => {}
        },
      },
      tools: {
        register(definition) {
          tools.push(definition)
          return () => {}
        },
      },
      effect(fn) {
        return fn()
      },
    }
    apply(ctx)

    assert.equal(routes.length, 7)
    assert.ok(routes.every((route) => route.auth === 'required'), 'every route requires an authenticated peer')
    assert.deepEqual(tools.map((tool) => tool.name), ['tutorial_draft', 'tutorial_markdown', 'tutorial_list'])
    for (const tool of tools) {
      assert.equal(typeof tool.execute, 'function')
      assert.equal(tool.output.schema.type, 'object')
      assert.equal(typeof tool.output.render, 'function')
      assert.equal(tool.parameters.type, 'object')
    }

    const [draftTool, markdownTool, listTool] = tools
    const summary = await draftTool.execute({ sessionId: 'session-a' }, {})
    const allowed = Object.keys(draftTool.output.schema.properties)
    assert.deepEqual(Object.keys(summary).sort(), [...allowed].sort(), 'draft summary matches its output schema exactly')
    assert.equal(summary.steps, 1)
    assert.equal(typeof summary.id, 'string')
    const rendered = draftTool.output.render({ sessionId: 'session-a' }, summary)
    assert.ok(Array.isArray(rendered) && rendered[0].type === 'text' && rendered[0].text.includes(summary.id))

    const body = await markdownTool.execute({ id: summary.id }, {})
    assert.deepEqual(Object.keys(body).sort(), Object.keys(markdownTool.output.schema.properties).sort())
    assert.match(body.markdown, /npm test/)
    assert.equal(body.bytes, Buffer.byteLength(body.markdown, 'utf8'))
    assert.equal(markdownTool.output.render({ id: summary.id }, body)[0].text, body.markdown)

    const listed = await listTool.execute({}, {})
    assert.equal(listed.tutorials.length, 1)
    assert.deepEqual(Object.keys(listed.tutorials[0]).sort(), Object.keys(listTool.output.schema.properties.tutorials.items.properties).sort())

    await assert.rejects(() => markdownTool.execute({ id: 'tut-missing-0000' }, {}), /tutorial not found/)
  } finally {
    if (previous === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = previous
    await rm(home, { recursive: true, force: true })
  }
})
