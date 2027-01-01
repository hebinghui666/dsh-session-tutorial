import assert from 'node:assert/strict'
import test from 'node:test'
import { classifyTool, countChecks, extractTutorial, formatClock, isInsideDirectory, isRenderableDraft, renderMarkdown } from '../lib/extract.js'

/** Build one synthetic session log; seq and time advance with every event. */
function buildSession(build) {
  const events = []
  const push = (type, data, time) => {
    const seq = events.length
    events.push({ type, seq, time: time ?? 1_700_000_000_000 + seq * 1000, data })
    return seq
  }
  build(push)
  return { header: { id: 'session-test', createdAt: 1_700_000_000_000, cwd: 'F:/work/demo', agentPreset: 'standard' }, events }
}

/** One assistant message carrying the given content blocks. */
function assistant(turn, step, content) {
  return {
    turn,
    step,
    message: { role: 'assistant', id: `a-${turn}-${step}`, source: { kind: 'model', provider: 'p', model: 'm' }, content },
  }
}

function toolCall(turn, step, callId, name, args) {
  return { turn, step, callId, name, arguments: JSON.stringify(args) }
}

function toolResult(turn, step, callId, text, options = {}) {
  return {
    turn,
    step,
    message: {
      role: 'tool',
      toolCallId: callId,
      source: { kind: 'tool', callId },
      content: [{ type: 'text', text }],
      isError: options.isError === true,
    },
    ...(options.error === undefined ? {} : { error: options.error }),
  }
}

test('classifyTool separates commands, edits, sources and noise', () => {
  assert.equal(classifyTool('pwsh'), 'command')
  assert.equal(classifyTool('bash'), 'command')
  assert.equal(classifyTool('apply_patch'), 'edit')
  assert.equal(classifyTool('write'), 'edit')
  assert.equal(classifyTool('web_fetch'), 'source')
  assert.equal(classifyTool('read'), 'noise')
  assert.equal(classifyTool('grep'), 'noise')
  assert.equal(classifyTool('list_agents'), 'noise')
  assert.equal(classifyTool('plugin_manager'), 'notable')
  assert.equal(classifyTool('motion_preview'), 'tool')
})

test('extracts chapters from human prompts and keeps evidence on every step', () => {
  const session = buildSession((push) => {
    push('turn/start', { turn: 1 })
    push('user/message', { role: 'user', id: 'u1', source: { kind: 'user' }, content: [{ type: 'text', text: '把 markdown 转成 HTML' }] })
    push('user/message', { role: 'user', id: 'u1b', source: { kind: 'runtime-context' }, content: [{ type: 'text', text: 'cwd: F:/work/demo' }] })
    push('assistant/message', assistant(1, 1, [
      { type: 'tool-call', id: 'c1', name: 'pwsh', arguments: '{"description":"跑测试","command":"npm test"}' },
    ]))
    push('tool/call', toolCall(1, 1, 'c1', 'pwsh', { description: '跑测试', command: 'npm test' }))
    push('tool/result', toolResult(1, 1, 'c1', 'ok\n[exit code: 0]'))
    push('tool/call', toolCall(1, 2, 'c2', 'read', { file_path: 'F:/work/demo/README.md' }))
    push('tool/result', toolResult(1, 2, 'c2', '# demo'))
    push('assistant/message', assistant(1, 3, [{ type: 'text', text: '转好了，HTML 在 out/index.html。' }]))
    push('turn/end', { turn: 1, reason: { kind: 'completed' } })
    push('turn/start', { turn: 2 })
    push('user/message', { role: 'user', id: 'u2', source: { kind: 'user' }, content: [{ type: 'text', text: '再补一条脚注' }] })
    push('tool/call', toolCall(2, 1, 'c3', 'apply_patch', { input: '*** Begin Patch\n*** Update File: F:/work/demo/out/index.html\n@@\n-old\n+new\n*** End Patch' }))
    push('tool/result', toolResult(2, 1, 'c3', 'Patch failed', { isError: true, error: { name: 'PatchError', code: 'PATCH_MISMATCH' } }))
    push('tool/call', toolCall(2, 2, 'c4', 'apply_patch', { input: '*** Begin Patch\n*** Update File: F:/work/demo/out/index.html\n@@\n-old\n+new\n*** End Patch' }))
    push('tool/result', toolResult(2, 2, 'c4', 'applied'))
    push('tool/call', toolCall(2, 3, 'c5', 'plugin_manager', { action: 'list_plugins' }))
    push('tool/result', toolResult(2, 3, 'c5', '[]'))
    push('tool/call', toolCall(2, 4, 'c6', 'plugin_manager', { action: 'install_bundle', target: 'dsh-foo' }))
    push('tool/result', toolResult(2, 4, 'c6', 'installed'))
    push('assistant/message', assistant(2, 5, [{ type: 'text', text: '脚注补好了。' }]))
    push('turn/end', { turn: 2, reason: { kind: 'completed' } })
  })

  const draft = extractTutorial({ header: session.header, events: session.events })

  assert.equal(draft.sessionId, 'session-test')
  assert.equal(draft.cwd, 'F:/work/demo')
  assert.equal(draft.model, 'p/m')
  assert.equal(draft.chapters.length, 2, 'runtime-context messages must not start a chapter')
  assert.equal(draft.goal, '把 markdown 转成 HTML')

  const first = draft.chapters[0]
  assert.equal(first.steps.length, 1, 'the read call is noise')
  assert.equal(first.steps[0].kind, 'command')
  assert.equal(first.steps[0].command, 'npm test')
  assert.equal(first.steps[0].title, '跑测试')
  assert.equal(first.steps[0].exitCode, 0)
  assert.equal(first.steps[0].status, 'ok')
  assert.ok(first.steps[0].seq > 0)
  assert.equal(first.summary, '转好了，HTML 在 out/index.html。')

  const second = draft.chapters[1]
  const kinds = second.steps.map((step) => `${step.kind}:${step.tool}`)
  assert.deepEqual(kinds, ['edit:apply_patch', 'edit:apply_patch', 'tool:plugin_manager'], 'list_plugins must not become a step')
  assert.deepEqual(second.steps[0].paths, ['F:/work/demo/out/index.html'])
  assert.equal(second.steps[0].status, 'error')
  assert.equal(second.steps[1].status, 'ok')
  assert.equal(second.steps[0].stats.added, 1)
  assert.equal(second.steps[0].stats.removed, 1)
  assert.equal(second.pitfalls.length, 1)
  assert.equal(second.pitfalls[0].resolved, true)
  assert.equal(second.steps[2].summary, 'install_bundle dsh-foo')

  const counts = countChecks(draft.checks)
  assert.equal(counts.fail, 0, JSON.stringify(draft.checks, null, 2))
  assert.equal(counts.pass + counts.warn + counts.unknown, draft.checks.length)
  const byId = new Map(draft.checks.map((check) => [check.id, check]))
  assert.equal(byId.get('goal').status, 'pass')
  assert.equal(byId.get('pitfalls').status, 'pass')
  assert.equal(byId.get('outcome').status, 'pass')
  assert.equal(byId.get('evidence').status, 'pass')

  const markdown = renderMarkdown(draft)
  assert.match(markdown, /# 把 markdown 转成 HTML/)
  assert.match(markdown, /npm test/)
  assert.match(markdown, /证据：事件 seq \d+/)
  assert.match(markdown, /PATCH_MISMATCH/)
  assert.match(markdown, /## 验证/)
})

test('caps steps per chapter and reports the omission', () => {
  const session = buildSession((push) => {
    push('turn/start', { turn: 1 })
    push('user/message', { role: 'user', id: 'u1', source: { kind: 'user' }, content: [{ type: 'text', text: '批量跑' }] })
    for (let index = 0; index < 12; index += 1) {
      const callId = `c${index}`
      push('tool/call', toolCall(1, 1, callId, 'pwsh', { command: `echo ${index}` }))
      push('tool/result', toolResult(1, 1, callId, `[exit code: 0]`))
    }
    push('turn/end', { turn: 1, reason: { kind: 'completed' } })
  })

  const draft = extractTutorial({ header: session.header, events: session.events, options: { maxStepsPerChapter: 4 } })
  const steps = draft.chapters[0].steps
  assert.equal(steps.length, 5)
  assert.equal(steps[3].kind, 'gap')
  assert.equal(steps[3].omitted, 8)
  assert.equal(draft.stats.steps, 4)
})

test('flags a session without a human goal and a failed ending', () => {
  const session = buildSession((push) => {
    push('turn/start', { turn: 1 })
    push('user/message', { role: 'user', id: 'u1', source: { kind: 'runtime-context' }, content: [{ type: 'text', text: 'env only' }] })
    push('tool/call', toolCall(1, 1, 'c1', 'pwsh', { command: 'npm run build' }))
    push('tool/result', toolResult(1, 1, 'c1', 'boom', { isError: true, error: { name: 'ShellError', code: 'SHELL_FAILED' } }))
    push('turn/end', { turn: 1, reason: { kind: 'error', error: { message: 'boom', code: 'ERR' } } })
  })

  const draft = extractTutorial({ header: session.header, events: session.events })
  const byId = new Map(draft.checks.map((check) => [check.id, check]))
  assert.equal(byId.get('goal').status, 'fail')
  assert.equal(byId.get('outcome').status, 'fail')
  assert.equal(byId.get('pitfalls').status, 'warn')
  assert.equal(draft.chapters.length, 0)
})

test('keeps only the last turn when asked', () => {
  const session = buildSession((push) => {
    for (const turn of [1, 2, 3]) {
      push('turn/start', { turn })
      push('user/message', { role: 'user', id: `u${turn}`, source: { kind: 'user' }, content: [{ type: 'text', text: `第 ${turn} 轮` }] })
      push('turn/end', { turn, reason: { kind: 'completed' } })
    }
  })
  const draft = extractTutorial({ header: session.header, events: session.events, options: { focus: 'last-turn' } })
  assert.equal(draft.chapters.length, 1)
  assert.equal(draft.chapters[0].prompt, '第 3 轮')
  assert.equal(draft.omittedChapters, 2)
})

test('formatClock renders a stable clock for a timestamp', () => {
  assert.equal(formatClock(1_700_000_000_000).length, 8)
  assert.equal(formatClock(undefined), '')
})

test('the same log and a pinned clock yield identical drafts and Markdown', () => {
  const session = buildSession((push) => {
    push('turn/start', { turn: 1 })
    push('user/message', { role: 'user', id: 'u1', source: { kind: 'user' }, content: [{ type: 'text', text: '固定时钟' }] })
    push('tool/call', toolCall(1, 1, 'c1', 'pwsh', { description: '跑', command: 'echo ok' }))
    push('tool/result', toolResult(1, 1, 'c1', 'ok\n[exit code: 0]'))
    push('turn/end', { turn: 1, reason: { kind: 'completed' } })
  })
  const now = 1_800_000_000_000
  const first = extractTutorial({ header: session.header, events: session.events, options: { now } })
  const second = extractTutorial({ header: session.header, events: session.events, options: { now } })
  assert.equal(first.generatedAt, now)
  assert.deepEqual(first, second)
  assert.equal(renderMarkdown(first), renderMarkdown(second))
})

test('path containment respects directory boundaries and separators', () => {
  assert.equal(isInsideDirectory('F:/work/demo/out/a.txt', 'F:/work/demo'), true)
  assert.equal(isInsideDirectory('F:\\work\\demo\\out\\a.txt', 'F:/work/demo'), true)
  assert.equal(isInsideDirectory('F:/work/demo2/a.txt', 'F:/work/demo'), false, 'a sibling prefix is not inside the cwd')
  assert.equal(isInsideDirectory('F:/work/demo', 'F:/work/demo/'), true)
  assert.equal(isInsideDirectory('/home/me/proj/a.txt', '/home/me/proj'), true)
  assert.equal(isInsideDirectory('/home/me/proj2/a.txt', '/home/me/proj'), false)
  assert.equal(isInsideDirectory('relative/a.txt', ''), false)

  const session = buildSession((push) => {
    push('turn/start', { turn: 1 })
    push('user/message', { role: 'user', id: 'u1', source: { kind: 'user' }, content: [{ type: 'text', text: '写两个文件' }] })
    push('tool/call', toolCall(1, 1, 'c1', 'write', { file_path: 'F:/work/demo/inside.txt', content: 'a' }))
    push('tool/result', toolResult(1, 1, 'c1', 'ok'))
    push('tool/call', toolCall(1, 2, 'c2', 'write', { file_path: 'F:/work/demo2/outside.txt', content: 'b' }))
    push('tool/result', toolResult(1, 2, 'c2', 'ok'))
    push('turn/end', { turn: 1, reason: { kind: 'completed' } })
  })
  const draft = extractTutorial({
    header: session.header,
    events: session.events,
    options: { now: 1_800_000_000_000, pathExists: () => false },
  })
  const files = draft.checks.find((check) => check.id === 'files')
  assert.equal(files.status, 'warn')
  assert.match(files.detail, /^1 个路径/, 'only the path under cwd is probed and reported missing')
})

test('files check never claims an unprobed path exists', () => {
  const session = buildSession((push) => {
    push('turn/start', { turn: 1 })
    push('user/message', { role: 'user', id: 'u1', source: { kind: 'user' }, content: [{ type: 'text', text: '写文件' }] })
    push('tool/call', toolCall(1, 1, 'c1', 'write', { file_path: 'F:/work/demo/a.txt', content: 'a' }))
    push('tool/result', toolResult(1, 1, 'c1', 'ok'))
    push('turn/end', { turn: 1, reason: { kind: 'completed' } })
  })
  const filesOf = (options) => extractTutorial({ header: session.header, events: session.events, options }).checks.find((check) => check.id === 'files')
  // No probe at all (the CLI default) must be unknown, not a false pass.
  assert.equal(filesOf({ now: 1 }).status, 'unknown')
  assert.equal(filesOf({ now: 1, pathExists: () => undefined }).status, 'unknown')
  assert.equal(filesOf({ now: 1, pathExists: () => true }).status, 'pass')
  assert.equal(filesOf({ now: 1, pathExists: () => false }).status, 'warn')
})

test('step budget holds even at max=1', () => {
  const session = buildSession((push) => {
    push('turn/start', { turn: 1 })
    push('user/message', { role: 'user', id: 'u1', source: { kind: 'user' }, content: [{ type: 'text', text: '批量' }] })
    for (let index = 0; index < 12; index += 1) {
      push('tool/call', toolCall(1, 1, `c${index}`, 'bash', { command: `echo ${index}` }))
      push('tool/result', toolResult(1, 1, `c${index}`, '[exit code: 0]'))
    }
    push('turn/end', { turn: 1, reason: { kind: 'completed' } })
  })
  for (const max of [1, 2, 3]) {
    const draft = extractTutorial({ header: session.header, events: session.events, options: { maxStepsPerChapter: max, now: 1 } })
    const steps = draft.chapters[0].steps
    assert.equal(steps.filter((step) => step.kind !== 'gap').length, max, `max=${max} keeps exactly ${max} steps`)
    assert.equal(draft.stats.steps, max)
    assert.ok(steps.some((step) => step.kind === 'gap'), 'the omission is reported')
  }
})

test('code fences survive backticks inside commands and output', () => {
  const session = buildSession((push) => {
    push('turn/start', { turn: 1 })
    push('user/message', { role: 'user', id: 'u1', source: { kind: 'user' }, content: [{ type: 'text', text: '围栏' }] })
    push('tool/call', toolCall(1, 1, 'c1', 'bash', { command: 'echo ```' }))
    push('tool/result', toolResult(1, 1, 'c1', 'before ``` after\n[exit code: 0]'))
    push('turn/end', { turn: 1, reason: { kind: 'completed' } })
  })
  const markdown = renderMarkdown(extractTutorial({ header: session.header, events: session.events, options: { now: 1 } }))
  assert.ok(markdown.includes('````bash'), 'command block uses a 4-backtick fence')
  assert.ok(markdown.includes('echo ```'), 'command text is preserved intact')
  assert.ok(markdown.includes('````text'), 'output block uses a 4-backtick fence')

  const plain = buildSession((push) => {
    push('turn/start', { turn: 1 })
    push('user/message', { role: 'user', id: 'u1', source: { kind: 'user' }, content: [{ type: 'text', text: '普通' }] })
    push('tool/call', toolCall(1, 1, 'c1', 'bash', { command: 'echo ok' }))
    push('tool/result', toolResult(1, 1, 'c1', '[exit code: 0]'))
    push('turn/end', { turn: 1, reason: { kind: 'completed' } })
  })
  assert.ok(renderMarkdown(extractTutorial({ header: plain.header, events: plain.events, options: { now: 1 } })).includes('```bash'), 'a plain command still uses the minimal fence')
})

test('renderMarkdown tolerates a sparse or malformed draft', () => {
  const sparse = { title: 't', sessionId: 's', goal: 'g', chapters: [], stats: {} }
  assert.equal(typeof renderMarkdown(sparse), 'string')
  const malformed = {
    title: 't', sessionId: 's', goal: 'g', stats: {},
    chapters: [null, { index: 1, title: 'c', steps: [null, { kind: 'tool', tool: 'x', seq: 1, time: 1 }] }],
    checks: [null], sources: [null],
  }
  assert.equal(typeof renderMarkdown(malformed), 'string')
  const editNoPaths = { title: 't', chapters: [{ index: 1, title: 'c', steps: [{ kind: 'edit', seq: 1, time: 1, label: '1.1', title: 'e' }] }], checks: [], sources: [] }
  assert.equal(typeof renderMarkdown(editNoPaths), 'string')
})

test('isRenderableDraft rejects the shapes that crash rendering', () => {
  assert.equal(isRenderableDraft({ title: 't', chapters: [], checks: [], sources: [] }), true)
  assert.equal(isRenderableDraft({ title: 't', chapters: [null], checks: [], sources: [] }), false)
  assert.equal(isRenderableDraft({ title: 't', chapters: [{ steps: [] }], sources: [] }), false, 'missing checks')
  assert.equal(isRenderableDraft({ title: 't', chapters: [{ steps: null }], checks: [], sources: [] }), false)
  assert.equal(isRenderableDraft({ title: 1, chapters: [], checks: [], sources: [] }), false)
  assert.equal(isRenderableDraft(null), false)
})
