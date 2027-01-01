/**
 * Session → tutorial extraction.
 *
 * Everything in this module is deterministic: the same Session events produce
 * the same tutorial, with no model call and no clock other than the event
 * times. That is the point of the plugin — a tutorial is only worth publishing
 * if each step can point at the event that proves it happened.
 *
 * The input is the plain `SessionEvent[]` a `sessionQuery.readSession()` call
 * returns, so the extractor can be unit-tested without a running Host.
 */

/** Tools that run something in the session's shell. */
const COMMAND_TOOLS = new Set(['bash', 'pwsh', 'run_code', 'terminal', 'terminal_open', 'exec', 'shell'])

/** Tools that change files. */
const EDIT_TOOLS = new Set(['write', 'edit', 'apply_patch', 'str_replace_editor', 'notebook_edit', 'multi_edit'])

/** Tools whose value is a reference, not a step: they feed the source list. */
const SOURCE_TOOLS = new Set(['web_search', 'web_fetch'])

/**
 * Read-only or orchestration tools that never become a tutorial step. Listing
 * them explicitly keeps the rule auditable: a tool absent from this set and
 * not matched by the read-only prefixes below is treated as a step, because an
 * unknown tool is more likely to have done something than to have been noise.
 */
const NOISE_TOOLS = new Set([
  'read',
  'read_image',
  'grep',
  'glob',
  'skill',
  'todo_write',
  'ask_user_question',
  'list_agents',
  'send_message',
  'wait_agent',
  'list_subagent_models',
  'job_list',
  'job_output',
  'job_kill',
  'cordis_inspect',
  'plugin_market',
  'browser_tabs',
  'browser_snapshot',
  'canvas_state',
  'view_canvas',
  'modlens_read_image',
  'present',
  'get_goal',
  'update_goal',
  'schedule_list',
  'schedule_view',
  'team_task_list',
  'team_task_get',
  'task_board_list',
  'task_board_get',
  'get_image_generation_task',
  'cancel_image_generation_task',
  'list_workspace_dependencies',
  'plugin_manager_list',
])

/** `plugin_manager` only counts when it changes the profile. */
const MUTATING_PLUGIN_ACTIONS = new Set([
  'install_bundle',
  'remove_bundle',
  'update_bundle',
  'set_plugin',
  'set_bundle',
  'set_version_exemption',
  'install',
  'remove',
  'enable',
  'disable',
])

/** Read-only name shapes that are noise even when the exact name is unknown. */
const NOISE_PREFIXES = ['list_', 'get_', 'session_search', 'session_trace', 'session_event_', 'task_board_', 'team_task_']

/**
 * Classify one tool name.
 * @param {string} name - the tool name recorded on `tool/call`.
 * @returns {'command'|'edit'|'source'|'noise'|'notable'|'tool'} the step class.
 */
export function classifyTool(name) {
  const tool = String(name ?? '')
  if (COMMAND_TOOLS.has(tool)) return 'command'
  if (EDIT_TOOLS.has(tool)) return 'edit'
  if (SOURCE_TOOLS.has(tool)) return 'source'
  if (NOISE_TOOLS.has(tool)) return 'noise'
  if (tool === 'plugin_manager') return 'notable'
  if (NOISE_PREFIXES.some((prefix) => tool.startsWith(prefix))) return 'noise'
  return 'tool'
}

/** Concatenate the text blocks of one message content array. */
function textOf(content) {
  if (!Array.isArray(content)) return ''
  const parts = []
  for (const block of content) {
    if (block !== null && typeof block === 'object' && block.type === 'text' && typeof block.text === 'string') {
      parts.push(block.text)
    }
  }
  return parts.join('\n')
}

/** Parse tool arguments, tolerating truncated or non-object payloads. */
function parseArgs(raw) {
  if (typeof raw !== 'string' || raw.trim() === '') return {}
  try {
    const value = JSON.parse(raw)
    return value !== null && typeof value === 'object' && !Array.isArray(value) ? value : {}
  } catch {
    return {}
  }
}

/** First non-empty line, cut to `max` characters. */
function firstLine(text, max = 120) {
  const line = String(text ?? '')
    .split('\n')
    .map((entry) => entry.trim())
    .find((entry) => entry !== '')
  if (line === undefined) return ''
  return line.length > max ? `${line.slice(0, max - 1)}…` : line
}

/** Trim and bound one output excerpt. */
function excerpt(text, max) {
  const value = String(text ?? '')
    .replace(/\r\n/g, '\n')
    .trim()
  if (value === '') return ''
  if (value.length <= max) return value
  return `${value.slice(0, max).trimEnd()}\n…（共 ${value.length} 字符）`
}

/** Read the `[exit code: N]` marker the shell tools print. */
function matchExit(text) {
  const found = /\[exit code:\s*(\d+)\]/i.exec(String(text ?? ''))
  return found === null ? null : Number(found[1])
}

/** Files a patch touches, from its `*** Update File:` style headers. */
function patchPaths(input) {
  const paths = []
  if (typeof input !== 'string') return paths
  const pattern = /^\*\*\* (?:Update|Add|Delete) File:\s*(.+)$/gm
  let match
  while ((match = pattern.exec(input)) !== null) {
    const path = match[1].trim()
    if (path !== '' && !paths.includes(path)) paths.push(path)
  }
  return paths
}

/** Added and removed line counts of one patch body. */
function patchStats(input) {
  if (typeof input !== 'string') return null
  let added = 0
  let removed = 0
  for (const line of input.split('\n')) {
    if (line.startsWith('+') && !line.startsWith('+++')) added += 1
    else if (line.startsWith('-') && !line.startsWith('---')) removed += 1
  }
  return added + removed === 0 ? null : { added, removed }
}

/** Line count of a text, for write-style steps. */
function lineCount(text) {
  const value = String(text ?? '')
  if (value === '') return 0
  return value.split('\n').length
}

/**
 * Normalize a path for containment checks: forward slashes, no trailing
 * slash, and drive-letter paths lowercased because Windows compares them
 * case-insensitively.
 */
function normalizePathForCompare(value) {
  let out = String(value ?? '')
    .replace(/\\/g, '/')
    .replace(/\/+$/, '')
  if (/^[a-zA-Z]:/.test(out)) out = out.toLowerCase()
  return out
}

/**
 * Whether `candidate` is `directory` itself or lies beneath it. A plain
 * `startsWith` would let `F:/work/demo2` pass as inside `F:/work/demo`.
 */
export function isInsideDirectory(candidate, directory) {
  if (typeof candidate !== 'string' || candidate === '') return false
  if (typeof directory !== 'string' || directory === '') return false
  const target = normalizePathForCompare(candidate)
  const base = normalizePathForCompare(directory)
  if (base === '') return false
  return target === base || target.startsWith(`${base}/`)
}

/** Human clock for one event time in the Host's zone. */
export function formatClock(time) {
  if (typeof time !== 'number' || !Number.isFinite(time)) return ''
  const date = new Date(time)
  const pad = (value) => String(value).padStart(2, '0')
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

/** Human date for one event time in the Host's zone. */
export function formatDate(time) {
  if (typeof time !== 'number' || !Number.isFinite(time)) return ''
  const date = new Date(time)
  const pad = (value) => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

/**
 * Build one step from a tool call and its result.
 * @returns {object|null} the step, or null when the call carries nothing to show.
 */
function buildStep(call, result, options) {
  const tool = String(call?.data?.name ?? '')
  const kind = classifyTool(tool)
  const args = parseArgs(call?.data?.arguments)
  const resultText = textOf(result?.data?.message?.content)
  const failed = result?.data?.message?.isError === true || result?.data?.error !== undefined
  const status = failed ? 'error' : 'ok'
  const base = {
    kind: 'tool',
    tool,
    callId: call?.data?.callId ?? '',
    seq: call?.seq ?? -1,
    time: call?.time ?? 0,
    status,
    durationMs: result === undefined ? null : Math.max(0, (result.time ?? 0) - (call?.time ?? 0)),
    errorCode: failed ? String(result?.data?.error?.code ?? '') : '',
  }

  if (kind === 'command') {
    const command = String(args.command ?? args.code ?? args.cmd ?? args.script ?? '').trim()
    if (command === '') return null
    return {
      ...base,
      kind: 'command',
      title: String(args.description ?? '').trim() || `运行 ${tool}`,
      command,
      lang: tool === 'pwsh' ? 'powershell' : tool === 'bash' ? 'bash' : 'text',
      cwd: String(args.cwd ?? '').trim(),
      output: excerpt(resultText, options.outputChars),
      exitCode: matchExit(resultText),
    }
  }

  if (kind === 'edit') {
    let paths = []
    if (tool === 'apply_patch') paths = patchPaths(args.input)
    else if (typeof args.file_path === 'string') paths = [args.file_path]
    else if (Array.isArray(args.paths)) paths = args.paths.filter((entry) => typeof entry === 'string')
    const stats = tool === 'apply_patch' ? patchStats(args.input) : null
    const verb = tool === 'write' ? '写入' : tool === 'apply_patch' ? '打补丁' : tool === 'edit' ? '修改' : '编辑'
    const target = paths[0] ?? String(args.file_path ?? args.path ?? '').trim()
    return {
      ...base,
      kind: 'edit',
      title: target === '' ? `${verb}文件` : `${verb} ${target}`,
      paths,
      stats: stats ?? (tool === 'write' ? { added: lineCount(args.content), removed: 0 } : null),
      output: excerpt(resultText, Math.min(options.outputChars, 300)),
    }
  }

  // A generic tool step: name plus the one argument that says what it did.
  const summary = describeToolArgs(tool, args)
  return {
    ...base,
    kind: 'tool',
    title: tool,
    summary,
    output: excerpt(resultText, Math.min(options.outputChars, 300)),
  }
}

/** One short phrase describing a generic tool call. */
function describeToolArgs(tool, args) {
  if (tool === 'plugin_manager') {
    const action = String(args.action ?? '')
    const target = String(args.target ?? args.name ?? '')
    return target === '' ? action : `${action} ${target}`
  }
  for (const key of ['name', 'id', 'action', 'query', 'url', 'path', 'file', 'description', 'prompt', 'skill']) {
    const value = args[key]
    if (typeof value === 'string' && value.trim() !== '') return `${key}: ${firstLine(value, 90)}`
  }
  return ''
}

/**
 * Keep the most instructive steps of one chapter when a chapter has more than
 * the budget: the opening moves explain the setup, the closing ones show how
 * the work ended. The omitted middle is reported, never silently dropped.
 */
function selectSteps(steps, max) {
  if (steps.length <= max) return steps
  // Keep the opening and closing moves within budget. tail is capped so that
  // head + tail never exceeds max (max=1 must keep exactly one step), and a
  // zero tail takes nothing — slice(-0) would otherwise return the whole array.
  const tail = Math.min(Math.max(1, Math.floor(max / 3)), max - 1)
  const head = max - tail
  const tailSteps = tail > 0 ? steps.slice(-tail) : []
  const kept = [...steps.slice(0, head), ...tailSteps]
  const omitted = steps.length - kept.length
  const boundary = kept[Math.min(head, kept.length - 1)]
  const gap = { kind: 'gap', omitted, seq: boundary?.seq ?? -1, time: boundary?.time ?? 0, status: 'ok', tool: '' }
  return [...kept.slice(0, head), gap, ...kept.slice(head)]
}

/** Collect every URL a session mentioned, for the link check. */
function collectSessionUrls(events) {
  const urls = new Set()
  const add = (value) => {
    if (typeof value !== 'string') return
    const found = value.match(/https?:\/\/[^\s"'<>`)\]]+/g)
    if (found === null) return
    for (const url of found) urls.add(url.replace(/[.,;:]+$/, ''))
  }
  for (const event of events) {
    if (event.type === 'tool/call') {
      const args = parseArgs(event.data?.arguments)
      add(args.url)
      add(args.input)
      add(args.command)
    } else if (event.type === 'assistant/message') {
      add(textOf(event.data?.message?.content))
    } else if (event.type === 'user/message') {
      add(textOf(event.data?.content))
    }
  }
  return urls
}

/**
 * Extract one tutorial draft from a session log.
 * @param {object} input
 * @param {{id: string, createdAt: number, cwd?: string, agentPreset?: string}} input.header - session header.
 * @param {readonly object[]} input.events - the session's events, in seq order.
 * @param {object} [input.options] - caps and the optional path probe.
 * @returns {object} the draft, including deterministic checks.
 */
export function extractTutorial({ header, events, options = {} }) {
  const opts = {
    maxChapters: 8,
    maxStepsPerChapter: 8,
    outputChars: 400,
    focus: 'all',
    // `now` pins generatedAt so the same log + same clock yields byte-identical
    // drafts and Markdown (tests and diffs rely on it).
    now: undefined,
    pathExists: () => undefined,
    ...options,
  }
  const generatedAt = typeof opts.now === 'number' && Number.isFinite(opts.now) ? opts.now : Date.now()
  const sorted = [...events].sort((left, right) => (left.seq ?? 0) - (right.seq ?? 0))

  const results = new Map()
  for (const event of sorted) {
    if (event.type !== 'tool/result') continue
    const callId = event.data?.message?.toolCallId
    if (typeof callId === 'string' && callId !== '') results.set(callId, event)
  }

  let title = ''
  let model = ''
  let lastTurnEnd = null
  let totalErrors = 0
  let turn = 0
  for (const event of sorted) {
    if (event.type === 'session/title' && typeof event.data?.title === 'string' && event.data.title.trim() !== '') {
      title = event.data.title.trim()
    } else if (event.type === 'turn/start') {
      turn = event.data?.turn ?? turn
    } else if (event.type === 'turn/end') {
      lastTurnEnd = event.data?.reason?.kind ?? null
    } else if (event.type === 'assistant/message' && event.data?.message?.source?.kind === 'model') {
      model = `${event.data.message.source.provider ?? ''}/${event.data.message.source.model ?? ''}`
    } else if (event.type === 'tool/result' && (event.data?.message?.isError === true || event.data?.error !== undefined)) {
      totalErrors += 1
    }
  }

  // Chapters follow the human prompts: each one starts a unit a reader can
  // follow, and the runtime-context messages the Host injects never do.
  const chapters = []
  let current = null
  for (const event of sorted) {
    if (event.type === 'turn/start') {
      turn = event.data?.turn ?? turn
      continue
    }
    if (event.type === 'user/message' && event.data?.source?.kind === 'user') {
      const prompt = textOf(event.data.content).trim()
      current = {
        turn,
        seq: event.seq ?? -1,
        time: event.time ?? 0,
        prompt,
        calls: [],
        errors: [],
        assistantText: '',
        endedAt: null,
        endReason: null,
      }
      chapters.push(current)
      continue
    }
    if (current === null) continue
    if (event.type === 'tool/call') {
      current.calls.push(event)
      continue
    }
    if (event.type === 'tool/result') {
      const failed = event.data?.message?.isError === true || event.data?.error !== undefined
      if (failed) {
        const callId = event.data?.message?.toolCallId ?? ''
        const call = current.calls.find((entry) => entry.data?.callId === callId)
        current.errors.push({
          tool: String(call?.data?.name ?? ''),
          code: String(event.data?.error?.code ?? ''),
          message: excerpt(textOf(event.data?.message?.content), 200),
          seq: event.seq ?? -1,
        })
      }
      continue
    }
    if (event.type === 'assistant/message') {
      const text = textOf(event.data?.message?.content).trim()
      if (text !== '') current.assistantText = text
      continue
    }
    if (event.type === 'turn/end' && current.turn === (event.data?.turn ?? current.turn)) {
      current.endedAt = event.time ?? 0
      current.endReason = event.data?.reason?.kind ?? null
    }
  }

  // The most recent turns are the ones a reader is most likely to repeat, so a
  // session with more chapters than the budget keeps its tail.
  const budget = Math.max(1, opts.maxChapters)
  let keptChapters = chapters
  let omittedChapters = 0
  if (opts.focus === 'last-turn' && chapters.length > 1) {
    keptChapters = chapters.slice(-1)
    omittedChapters = chapters.length - 1
  } else if (chapters.length > budget) {
    keptChapters = chapters.slice(-budget)
    omittedChapters = chapters.length - keptChapters.length
  }

  const sources = []
  const sourceKeys = new Set()
  const stats = { events: sorted.length, turns: 0, commands: 0, edits: 0, tools: 0, errors: 0, chapters: 0, steps: 0 }
  const chapterViews = []

  for (const [offset, chapter] of keptChapters.entries()) {
    const steps = []
    for (const call of chapter.calls) {
      const tool = String(call.data?.name ?? '')
      const kind = classifyTool(tool)
      if (kind === 'noise') continue
      if (kind === 'source') {
        const args = parseArgs(call.data?.arguments)
        const result = results.get(call.data?.callId)
        const meta = result?.data?.meta ?? {}
        const url = String(meta.url ?? args.url ?? '')
        const key = `${tool}:${url || String(args.query ?? '')}`
        if (url !== '' && !sourceKeys.has(key)) {
          sourceKeys.add(key)
          sources.push({ tool, url, statusCode: typeof meta.statusCode === 'number' ? meta.statusCode : null, title: firstLine(textOf(result?.data?.message?.content), 80) })
        } else if (url === '' && !sourceKeys.has(key)) {
          sourceKeys.add(key)
          const query = String(args.query ?? '').trim()
          if (query !== '') sources.push({ tool, url: '', statusCode: null, title: `搜索：${firstLine(query, 60)}` })
        }
        continue
      }
      if (kind === 'notable') {
        const args = parseArgs(call.data?.arguments)
        if (!MUTATING_PLUGIN_ACTIONS.has(String(args.action ?? ''))) continue
      }
      const step = buildStep(call, results.get(call.data?.callId), opts)
      if (step === null) continue
      steps.push(step)
    }

    const selected = selectSteps(steps, Math.max(1, opts.maxStepsPerChapter))
    for (const step of selected) {
      if (step.kind === 'gap') continue
      if (step.kind === 'command') stats.commands += 1
      else if (step.kind === 'edit') stats.edits += 1
      else stats.tools += 1
    }

    // A failure is "resolved" when the same tool later succeeded in this
    // chapter — judged over every call in the chapter, not only the steps the
    // budget kept, so a dropped retry never turns into a false warning.
    const outcomes = chapter.calls.map((call) => {
      const result = results.get(call.data?.callId)
      const failed = result?.data?.message?.isError === true || result?.data?.error !== undefined
      return { seq: call.seq ?? -1, tool: String(call.data?.name ?? ''), ok: result !== undefined && !failed }
    })
    const pitfalls = []
    for (const error of chapter.errors) {
      const later = outcomes.find((outcome) => outcome.ok && outcome.tool === error.tool && outcome.seq > error.seq)
      pitfalls.push({ ...error, resolved: later !== undefined, resolvedSeq: later?.seq ?? null })
    }
    stats.errors += pitfalls.filter((entry) => !entry.resolved).length

    const chapterTitle = firstLine(chapter.prompt, 60) || (chapter.turn > 0 ? `第 ${chapter.turn} 轮` : '未命名章节')
    const chapterView = {
      index: offset + 1,
      turn: chapter.turn,
      title: chapterTitle,
      prompt: chapter.prompt,
      startedAt: chapter.time,
      endedAt: chapter.endedAt,
      endReason: chapter.endReason,
      summary: excerpt(chapter.assistantText, 400),
      steps: selected.map((step, index) => ({ ...step, label: step.kind === 'gap' ? '' : `${offset + 1}.${index + 1}` })),
      pitfalls,
    }
    stats.chapters += 1
    stats.steps += chapterView.steps.filter((step) => step.kind !== 'gap').length
    chapterViews.push(chapterView)
  }

  stats.turns = chapters.length
  // Failures inside chapters that were dropped by the chapter budget (or that
  // happened before any human prompt) still deserve a mention in the checks.
  const keptErrors = keptChapters.reduce((sum, chapter) => sum + chapter.errors.length, 0)
  const orphanErrors = Math.max(0, totalErrors - keptErrors)
  const goal = chapters.length > 0 ? chapters[0].prompt : ''
  const draft = {
    version: 1,
    sessionId: String(header?.id ?? ''),
    title: title !== '' ? title : firstLine(goal, 50) || '未命名会话',
    goal,
    cwd: typeof header?.cwd === 'string' ? header.cwd : '',
    preset: typeof header?.agentPreset === 'string' ? header.agentPreset : '',
    model,
    createdAt: typeof header?.createdAt === 'number' ? header.createdAt : 0,
    generatedAt,
    sessionEndReason: lastTurnEnd,
    orphanErrors,
    omittedChapters,
    chapters: chapterViews,
    sources,
    stats,
    checks: [],
  }
  draft.checks = verifyTutorial(draft, { events: sorted, pathExists: opts.pathExists })
  return draft
}

/**
 * Deterministic checks over one draft. Each check answers "can a reader trust
 * this?", not "is this a good tutorial?" — the second question needs a human.
 * @param {object} draft - the extracted draft.
 * @param {{events: readonly object[], pathExists?: (path: string) => boolean|undefined}} context
 * @returns {Array<{id: string, status: string, label: string, detail: string}>}
 */
export function verifyTutorial(draft, context) {
  const checks = []
  const events = context.events ?? []

  checks.push(
    draft.goal.trim() === ''
      ? { id: 'goal', status: 'fail', label: '记录了目标', detail: '这次会话没有人类消息，教程缺少「要做什么」' }
      : { id: 'goal', status: 'pass', label: '记录了目标', detail: firstLine(draft.goal, 80) },
  )

  const stepList = draft.chapters.flatMap((chapter) => chapter.steps.filter((step) => step.kind !== 'gap'))
  checks.push(
    stepList.length === 0
      ? { id: 'steps', status: 'warn', label: '至少有一个可复述的步骤', detail: '这次会话没有命令、文件改动或工具动作，只能作为说明性记录' }
      : { id: 'steps', status: 'pass', label: '至少有一个可复述的步骤', detail: `${stepList.length} 个步骤，来自 ${draft.chapters.length} 个章节` },
  )

  const evidenceOk = stepList.every((step) => Number.isInteger(step.seq) && step.seq >= 0 && step.time > 0)
  checks.push(
    evidenceOk
      ? { id: 'evidence', status: 'pass', label: '每个步骤都有事件证据', detail: '步骤按会话事件序号与时间戳定位，可在轨迹里复查' }
      : { id: 'evidence', status: 'fail', label: '每个步骤都有事件证据', detail: '有步骤缺少事件序号或时间，无法回溯' },
  )

  const commands = stepList.filter((step) => step.kind === 'command')
  const withResult = commands.filter((step) => step.durationMs !== null)
  checks.push(
    commands.length === 0
      ? { id: 'command-results', status: 'pass', label: '命令都有执行结果', detail: '这次会话没有命令步骤' }
      : withResult.length === commands.length
        ? { id: 'command-results', status: 'pass', label: '命令都有执行结果', detail: `${commands.length} 条命令都能找到对应的工具结果` }
        : { id: 'command-results', status: 'warn', label: '命令都有执行结果', detail: `${commands.length - withResult.length} 条命令没有结果（可能被中断）` },
  )

  const unresolved = draft.chapters.flatMap((chapter) => chapter.pitfalls.filter((entry) => !entry.resolved))
  const resolved = draft.chapters.flatMap((chapter) => chapter.pitfalls.filter((entry) => entry.resolved))
  const orphanErrors = draft.orphanErrors ?? 0
  checks.push(
    unresolved.length === 0 && orphanErrors === 0
      ? { id: 'pitfalls', status: 'pass', label: '失败的步骤都已说明', detail: resolved.length === 0 ? '没有失败步骤' : `${resolved.length} 次失败之后重试成功，已标为「已解决」` }
      : unresolved.length === 0
        ? { id: 'pitfalls', status: 'warn', label: '失败的步骤都已说明', detail: `${orphanErrors} 次失败发生在未纳入教程的章节里，读者看不到它们` }
        : { id: 'pitfalls', status: 'warn', label: '失败的步骤都已说明', detail: `${unresolved.length} 次失败没有后续成功的重试，读者可能照做会卡住` },
  )

  const lastChapter = draft.chapters.length === 0 ? null : draft.chapters[draft.chapters.length - 1]
  const outcome = draft.sessionEndReason ?? lastChapter?.endReason ?? null
  if (outcome === null || outcome === undefined) {
    checks.push({ id: 'outcome', status: 'warn', label: '会话正常结束', detail: '最后一轮没有结束事件，教程的结论可能还没落定' })
  } else if (outcome === 'completed') {
    checks.push({ id: 'outcome', status: 'pass', label: '会话正常结束', detail: '最后一轮以 completed 结束' })
  } else if (outcome === 'error' || outcome === 'max-tokens') {
    checks.push({ id: 'outcome', status: 'fail', label: '会话正常结束', detail: `最后一轮以 ${outcome} 结束，结论不可靠` })
  } else {
    checks.push({ id: 'outcome', status: 'warn', label: '会话正常结束', detail: `最后一轮以 ${outcome} 结束，教程只覆盖到中断处` })
  }

  const badSources = draft.sources.filter((source) => source.url !== '' && source.statusCode !== null && source.statusCode >= 400)
  checks.push(
    draft.sources.length === 0
      ? { id: 'sources', status: 'pass', label: '参考来源可访问', detail: '这次会话没有引用网页' }
      : badSources.length === 0
        ? { id: 'sources', status: 'pass', label: '参考来源可访问', detail: `${draft.sources.length} 个来源，抓取状态均为成功` }
        : { id: 'sources', status: 'warn', label: '参考来源可访问', detail: `${badSources.length} 个来源抓取失败，正文可能缺少依据` },
  )

  const sessionUrls = collectSessionUrls(events)
  const draftUrls = new Set()
  for (const source of draft.sources) if (source.url !== '') draftUrls.add(source.url)
  const invented = [...draftUrls].filter((url) => !sessionUrls.has(url))
  checks.push(
    invented.length === 0
      ? { id: 'links', status: 'pass', label: '链接都来自会话', detail: draftUrls.size === 0 ? '教程里没有外链' : `${draftUrls.size} 个链接都能在会话记录里找到` }
      : { id: 'links', status: 'fail', label: '链接都来自会话', detail: `${invented.length} 个链接在会话里没有出现过` },
  )

  const paths = [...new Set(stepList.flatMap((step) => (Array.isArray(step.paths) ? step.paths : [])))]
  if (paths.length === 0) {
    checks.push({ id: 'files', status: 'pass', label: '文件路径已核对', detail: '这次会话没有记录文件改动' })
  } else {
    // Probe each path once and keep three outcomes apart: confirmed present,
    // confirmed absent, and never probed. An unprobed path must not be reported
    // as existing — that would claim evidence the extractor never gathered.
    let missing = 0
    let outside = 0
    let unprobed = 0
    for (const path of paths) {
      if (!isInsideDirectory(path, draft.cwd)) {
        outside += 1
        continue
      }
      const verdict = context.pathExists?.(path)
      if (verdict === false) missing += 1
      else if (verdict !== true) unprobed += 1
    }
    const unverified = outside + unprobed
    if (missing > 0) {
      checks.push({ id: 'files', status: 'warn', label: '文件路径已核对', detail: `${missing} 个路径在当前磁盘上不存在，读者可能找不到文件` })
    } else if (unverified > 0) {
      const parts = []
      if (outside > 0) parts.push(`${outside} 个不在本机工作目录内`)
      if (unprobed > 0) parts.push(`${unprobed} 个未探测`)
      checks.push({ id: 'files', status: 'unknown', label: '文件路径已核对', detail: `${parts.join('、')}，未核验` })
    } else {
      checks.push({ id: 'files', status: 'pass', label: '文件路径已核对', detail: `${paths.length} 个路径都存在` })
    }
  }

  return checks
}

/** Count checks by status. */
export function countChecks(checks) {
  const counts = { pass: 0, warn: 0, fail: 0, unknown: 0 }
  for (const check of checks ?? []) {
    if (Object.hasOwn(counts, check.status)) counts[check.status] += 1
  }
  return counts
}

/** A code fence longer than any backtick run in the body, so embedded triple
 * backticks cannot close the block early. */
function fenceFor(text) {
  let longest = 0
  for (const match of String(text ?? '').matchAll(/`+/g)) longest = Math.max(longest, match[0].length)
  return '`'.repeat(Math.max(3, longest + 1))
}

/** Push one fenced code block, choosing a fence the body cannot break. */
function pushFenced(lines, label, lang, body) {
  const fence = fenceFor(body)
  if (label !== '') lines.push(label, '')
  lines.push(`${fence}${lang}`, String(body ?? ''), fence, '')
}

/** Markdown one-liner for one check status. */
function checkMark(status) {
  if (status === 'pass') return '✅'
  if (status === 'warn') return '⚠️'
  if (status === 'fail') return '❌'
  return '◻️'
}

/**
 * Render one draft as the Markdown a reader can publish.
 * @param {object} draft - the extracted draft.
 * @returns {string} the Markdown document.
 */
export function renderMarkdown(input) {
  // Normalize once so a sparse or malformed draft still renders instead of
  // throwing: missing arrays default to empty, null entries are dropped, and
  // every chapter carries a steps/pitfalls array.
  const draft = {
    title: typeof input?.title === 'string' ? input.title : '未命名会话',
    sessionId: typeof input?.sessionId === 'string' ? input.sessionId : '',
    goal: typeof input?.goal === 'string' ? input.goal : '',
    cwd: typeof input?.cwd === 'string' ? input.cwd : '',
    preset: typeof input?.preset === 'string' ? input.preset : '',
    model: typeof input?.model === 'string' ? input.model : '',
    createdAt: input?.createdAt ?? 0,
    generatedAt: input?.generatedAt ?? 0,
    stats: input?.stats ?? {},
    chapters: (Array.isArray(input?.chapters) ? input.chapters : [])
      .filter((chapter) => chapter !== null && typeof chapter === 'object')
      .map((chapter) => ({
        ...chapter,
        steps: (Array.isArray(chapter.steps) ? chapter.steps : []).filter((step) => step !== null && typeof step === 'object'),
        pitfalls: (Array.isArray(chapter.pitfalls) ? chapter.pitfalls : []).filter((entry) => entry !== null && typeof entry === 'object'),
      })),
    sources: (Array.isArray(input?.sources) ? input.sources : []).filter((source) => source !== null && typeof source === 'object'),
    checks: (Array.isArray(input?.checks) ? input.checks : []).filter((check) => check !== null && typeof check === 'object'),
  }
  const lines = []
  lines.push(`# ${draft.title}`, '')
  lines.push(`> 从一次真实的 DSH 会话整理，步骤都带事件证据。`)
  lines.push(`>`)
  lines.push(`> 来源会话 \`${draft.sessionId}\` · 生成于 ${formatDate(draft.generatedAt)} · 会话开始于 ${formatDate(draft.createdAt)}`)
  if (draft.cwd !== '') lines.push(`> 工作目录 \`${draft.cwd}\``)
  if (draft.model !== '' && draft.model !== '/') lines.push(`> 会话模型 \`${draft.model}\``)
  lines.push('')

  lines.push('## 目标', '')
  lines.push(draft.goal.trim() === '' ? '_（这次会话没有记录人类消息。）_' : draft.goal.trim(), '')

  const toolsUsed = [...new Set(draft.chapters.flatMap((chapter) => chapter.steps.filter((step) => step.kind !== 'gap').map((step) => step.tool)))].filter((tool) => tool !== '')
  const plugins = draft.chapters
    .flatMap((chapter) => chapter.steps)
    .filter((step) => step.kind === 'tool' && step.tool === 'plugin_manager' && step.summary !== '')
    .map((step) => step.summary)
  lines.push('## 前置条件', '')
  if (draft.cwd !== '') lines.push(`- 工作目录：\`${draft.cwd}\``)
  if (draft.preset !== '') lines.push(`- Agent 预设：\`${draft.preset}\``)
  if (toolsUsed.length > 0) lines.push(`- 会话中用到的工具：${toolsUsed.map((tool) => `\`${tool}\``).join('、')}`)
  if (plugins.length > 0) lines.push(`- 会话中改动了插件：${[...new Set(plugins)].map((entry) => `\`${entry}\``).join('、')}`)
  lines.push('')

  lines.push('## 步骤', '')
  if (draft.chapters.length === 0) lines.push('_（没有可复述的步骤。）_', '')
  for (const chapter of draft.chapters) {
    lines.push(`### ${chapter.index}. ${chapter.title}`, '')
    if (chapter.prompt !== draft.goal && chapter.prompt !== '') {
      lines.push(`> 你当时说：${firstLine(chapter.prompt, 120)}`, '')
    }
    for (const step of chapter.steps) {
      if (step.kind === 'gap') {
        lines.push(`- …（省略 ${step.omitted} 个步骤，可在会话轨迹里查看）`, '')
        continue
      }
      lines.push(`#### ${step.label} ${step.title}`, '')
      if (step.kind === 'command') {
        pushFenced(lines, '', step.lang, step.command)
        if (step.output !== '') pushFenced(lines, '输出：', 'text', step.output)
      } else if (step.kind === 'edit') {
        const paths = Array.isArray(step.paths) ? step.paths : []
        if (paths.length > 0) lines.push(`文件：${paths.map((path) => `\`${path}\``).join('、')}`, '')
        if (step.stats != null) lines.push(`变更：+${step.stats.added} / -${step.stats.removed} 行`, '')
        if (step.output !== '') pushFenced(lines, '结果：', 'text', step.output)
      } else {
        lines.push(`调用：\`${step.tool}\`${step.summary === '' ? '' : `（${step.summary}）`}`, '')
        if (step.output !== '') pushFenced(lines, '结果：', 'text', step.output)
      }
      const state = step.status === 'error' ? '失败' : '成功'
      lines.push(`> 证据：事件 seq ${step.seq} · ${formatClock(step.time)} · ${state}${step.durationMs === null ? '' : ` · 耗时 ${step.durationMs} ms`}`, '')
    }
  }

  lines.push('## 验证', '')
  for (const check of draft.checks) {
    lines.push(`- ${checkMark(check.status)} **${check.label}** — ${check.detail}`)
  }
  lines.push('')

  const pitfalls = draft.chapters.flatMap((chapter) => chapter.pitfalls.map((entry) => ({ ...entry, chapter: chapter.index })))
  if (pitfalls.length > 0) {
    lines.push('## 坑与解决', '')
    for (const entry of pitfalls) {
      const state = entry.resolved ? `已在 seq ${entry.resolvedSeq} 重试成功` : '没有重试成功，照做时请留意'
      lines.push(`- \`${entry.tool}\` 失败（${entry.code || '未标注错误码'}）：${firstLine(entry.message, 160)} — ${state}`)
    }
    lines.push('')
  }

  if (draft.sources.length > 0) {
    lines.push('## 参考来源', '')
    for (const source of draft.sources) {
      if (source.url !== '') {
        const status = source.statusCode === null ? '' : `（HTTP ${source.statusCode}）`
        lines.push(`- [${firstLine(source.title, 60) || source.url}](${source.url})${status}`)
      } else {
        lines.push(`- ${source.title}`)
      }
    }
    lines.push('')
  }

  lines.push('## 附录 · 证据清单', '')
  lines.push('| seq | 时间 | 类型 | 摘要 |', '| --- | --- | --- | --- |')
  for (const chapter of draft.chapters) {
    for (const step of chapter.steps) {
      if (step.kind === 'gap') continue
      const summary = step.kind === 'command' ? firstLine(step.command, 60) : step.kind === 'edit' ? (Array.isArray(step.paths) ? step.paths.join(', ') : '') || step.title : step.tool
      lines.push(`| ${step.seq} | ${formatClock(step.time)} | ${step.kind} | ${String(summary ?? '').replace(/\|/g, '\\|')} |`)
    }
  }
  lines.push('')
  lines.push('---', '')
  lines.push(`由 dsh-session-tutorial 生成 · 校验 ${draft.checks.filter((check) => check.status === 'pass').length} 项通过 / ${draft.checks.filter((check) => check.status === 'warn').length} 项提醒 / ${draft.checks.filter((check) => check.status === 'fail').length} 项失败`)
  lines.push('')
  return lines.join('\n')
}

/** Short JSON summary used by the panel list and the tool output. */
export function summarizeDraft(draft) {
  return {
    id: draft.id ?? '',
    title: draft.title,
    sessionId: draft.sessionId,
    chapters: draft.stats.chapters,
    steps: draft.stats.steps,
    checks: countChecks(draft.checks),
    createdAt: draft.createdAt,
    generatedAt: draft.generatedAt,
  }
}

/**
 * Whether a draft carries the structure renderMarkdown and the panel rely on.
 * Used at the /save boundary so a malformed record never enters the library and
 * later crashes every read/export of its id.
 * @param {unknown} draft
 * @returns {boolean}
 */
export function isRenderableDraft(draft) {
  if (draft === null || typeof draft !== 'object' || Array.isArray(draft)) return false
  if (typeof draft.title !== 'string') return false
  if (!Array.isArray(draft.chapters) || !Array.isArray(draft.checks) || !Array.isArray(draft.sources)) return false
  for (const chapter of draft.chapters) {
    if (chapter === null || typeof chapter !== 'object' || Array.isArray(chapter)) return false
    if (!Array.isArray(chapter.steps)) return false
  }
  return true
}
