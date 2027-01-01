/**
 * dsh-session-tutorial — Host half.
 *
 * Reads one Session log through `ctx.sessionQuery`, turns it into a tutorial
 * draft with `lib/extract.js`, stores drafts under `$DSH_HOME/session-tutorial`
 * and serves the studio panel over authenticated JSON routes. The same draft is
 * reachable from the model as `tutorial_draft` / `tutorial_markdown` tools.
 *
 * Nothing here calls a model: a tutorial is a deterministic projection of the
 * session's events, and every step carries the seq it came from.
 */
import { existsSync } from 'node:fs'
import { extractTutorial, isRenderableDraft, renderMarkdown, summarizeDraft } from './lib/extract.js'
import { TutorialStore } from './lib/store.js'

export const name = 'dsh-session-tutorial'
export const inject = ['webServer', 'tools', 'sessionQuery']

const VERSION = '0.1.1'
const API_PREFIX = '/api/session-tutorial'
const BODY_MAX_BYTES = 256 * 1024
const JSON_HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'no-store',
  'referrer-policy': 'no-referrer',
}

function sendJson(res, status, body) {
  res.writeHead(status, JSON_HEADERS)
  res.end(JSON.stringify(body))
}

function messageOf(error) {
  const message = error instanceof Error ? error.message : String(error)
  return message.slice(0, 400)
}

/** An error that carries an HTTP status, so client mistakes answer 4xx not 500. */
function httpError(status, message) {
  const error = new Error(message)
  error.status = status
  return error
}

async function readBody(req) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    size += buffer.length
    if (size > BODY_MAX_BYTES) throw new Error('body too large')
    chunks.push(buffer)
  }
  if (size === 0) return {}
  const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'))
  return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}
}

/**
 * Whether the authenticated Peer is the local owner. Every route is registered
 * with `auth: 'required'`, so the Host only admits a request with a live Peer
 * and hands that Peer to the handler; a missing Peer or any other principal is
 * refused instead of being treated as the owner.
 */
function isOwnerPeer(peer) {
  return peer?.principal?.kind === 'owner'
}

function queryOf(req) {
  try {
    return new URL(req.url ?? '/', 'http://127.0.0.1').searchParams
  } catch {
    return new URLSearchParams()
  }
}

/** Clamp a numeric option to a sane range. */
function clampInt(value, fallback, min, max) {
  const number = Number(value)
  if (!Number.isFinite(number)) return fallback
  return Math.min(max, Math.max(min, Math.round(number)))
}

function existsOnDisk(path) {
  try {
    return existsSync(path)
  } catch {
    return undefined
  }
}

/**
 * List recent top-level sessions with their titles. Titles come from one
 * batched observation; a session whose title cannot be read keeps its id.
 */
async function listSessions(query, limit) {
  const records = await query.listSessions()
  const candidates = records.filter((record) => {
    const header = record?.header ?? {}
    if ((header.delegationDepth ?? 0) > 0) return false
    if (header.origin === 'subagent' || header.origin === 'side') return false
    return true
  })
  const recent = candidates.slice(0, limit)
  const ids = recent.map((record) => record.header.id)
  const titles = new Map()
  if (ids.length > 0) {
    try {
      const observed = await query.readTitleSnapshots(ids)
      for (const entry of observed) {
        if (entry?.status === 'fulfilled' && typeof entry.value?.title?.title === 'string') {
          titles.set(entry.sessionId, entry.value.title.title)
        }
      }
    } catch {
      // Title lookup is best effort: rows fall back to their ids.
    }
  }
  return recent.map((record) => ({
    id: record.header.id,
    title: titles.get(record.header.id) ?? '',
    cwd: typeof record.header.cwd === 'string' ? record.header.cwd : '',
    createdAt: typeof record.header.createdAt === 'number' ? record.header.createdAt : 0,
    live: record.live === true,
    preset: typeof record.header.agentPreset === 'string' ? record.header.agentPreset : '',
  }))
}

/** Extract one draft from a session log. */
async function draftFor(query, sessionId, options) {
  const snapshot = await query.readSession(sessionId)
  return extractTutorial({
    header: snapshot.session,
    events: snapshot.events,
    options: { ...options, pathExists: existsOnDisk },
  })
}

function makeRoutes(ctx, store) {
  const handle = (work) => async (req, res, peer) => {
    if (!isOwnerPeer(peer)) {
      sendJson(res, 403, { ok: false, error: 'forbidden' })
      return
    }
    try {
      const body = await work(req)
      sendJson(res, 200, { ok: true, ...body })
    } catch (error) {
      const status = Number.isInteger(error?.status) ? error.status : 500
      sendJson(res, status, { ok: false, error: messageOf(error) })
    }
  }

  const route = (path, handler) => ({ kind: 'exact', path: `${API_PREFIX}${path}`, auth: 'required', handler })

  return [
    route('/health', handle(async () => ({ name, version: VERSION, store: store.root }))),

    route('/sessions', handle(async (req) => {
      const limit = clampInt(queryOf(req).get('limit'), 60, 1, 200)
      return { sessions: await listSessions(ctx.sessionQuery, limit) }
    })),

    route('/draft', handle(async (req) => {
      if (req.method !== 'POST') throw new Error('POST required')
      const body = await readBody(req)
      const sessionId = String(body.sessionId ?? '').trim()
      if (sessionId === '') throw new Error('sessionId is required')
      const draft = await draftFor(ctx.sessionQuery, sessionId, {
        focus: body.focus === 'last-turn' ? 'last-turn' : 'all',
        maxChapters: clampInt(body.maxChapters, 8, 1, 20),
        maxStepsPerChapter: clampInt(body.maxStepsPerChapter, 8, 1, 30),
      })
      return { draft, markdown: renderMarkdown(draft) }
    })),

    route('/save', handle(async (req) => {
      if (req.method !== 'POST') throw new Error('POST required')
      const body = await readBody(req)
      const draft = body.draft
      if (!isRenderableDraft(draft)) throw httpError(400, 'draft is missing or malformed')
      const saved = await store.save(draft)
      return { id: saved.id, savedAt: saved.savedAt, markdown: renderMarkdown(saved) }
    })),

    route('/tutorials', handle(async () => ({ tutorials: await store.list() }))),

    route('/tutorial', handle(async (req) => {
      const id = queryOf(req).get('id') ?? ''
      if (req.method === 'DELETE') return { removed: await store.remove(id) }
      const tutorial = await store.get(id)
      if (tutorial === undefined) throw new Error('tutorial not found')
      return { tutorial, markdown: renderMarkdown(tutorial) }
    })),

    route('/export', handle(async (req) => {
      if (req.method !== 'POST') throw new Error('POST required')
      const body = await readBody(req)
      const id = String(body.id ?? '').trim()
      const tutorial = await store.get(id)
      if (tutorial === undefined) throw new Error('tutorial not found')
      const format = body.format === 'json' ? 'json' : 'md'
      const text = format === 'md' ? renderMarkdown(tutorial) : `${JSON.stringify(tutorial, null, 2)}\n`
      const path = await store.exportFile(id, text, format)
      return { id, format, path, bytes: Buffer.byteLength(text) }
    })),
  ]
}

function registerTools(ctx, store) {
  const disposers = []

  disposers.push(ctx.tools.register({
    name: 'tutorial_draft',
    description: 'Use when the user says "turn this session into a tutorial", "write a how-to from what we just did", "把这个会话整理成教程" or "生成教程": read one Session log, extract its verified steps with event evidence, save a tutorial draft, and return its summary. Call tutorial_markdown with the returned id to get the Markdown body.',
    parameters: {
      type: 'object',
      properties: {
        sessionId: { type: 'string', description: 'Session id to read, e.g. session-…' },
        focus: { type: 'string', enum: ['all', 'last-turn'], description: 'all keeps every chapter; last-turn keeps only the final human turn.' },
        maxStepsPerChapter: { type: 'integer', description: 'Steps kept per chapter, 1-30 (default 8).' },
      },
      required: ['sessionId'],
      additionalProperties: false,
    },
    output: {
      schema: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          title: { type: 'string' },
          sessionId: { type: 'string' },
          chapters: { type: 'integer' },
          steps: { type: 'integer' },
          checks: {
            type: 'object',
            properties: { pass: { type: 'integer' }, warn: { type: 'integer' }, fail: { type: 'integer' }, unknown: { type: 'integer' } },
            required: ['pass', 'warn', 'fail', 'unknown'],
            additionalProperties: false,
          },
        },
        required: ['id', 'title', 'sessionId', 'chapters', 'steps', 'checks'],
        additionalProperties: false,
      },
      render(args, value) {
        return [{
          type: 'text',
          text: `教程草稿已保存：${value.title}（${value.id}）\n章节 ${value.chapters} · 步骤 ${value.steps} · 校验：通过 ${value.checks.pass} / 提醒 ${value.checks.warn} / 失败 ${value.checks.fail} / 未核验 ${value.checks.unknown}\n下一步：调用 tutorial_markdown 取得 Markdown 正文，再用 write 工具写入目标文件。`,
        }]
      },
    },
    async execute(args) {
      const sessionId = String(args?.sessionId ?? '').trim()
      if (sessionId === '') throw new Error('sessionId is required')
      const draft = await draftFor(ctx.sessionQuery, sessionId, {
        focus: args?.focus === 'last-turn' ? 'last-turn' : 'all',
        maxStepsPerChapter: clampInt(args?.maxStepsPerChapter, 8, 1, 30),
      })
      const saved = await store.save(draft)
      const summary = summarizeDraft(saved)
      // Only the keys the output schema declares: the Host validates every
      // tool result against it, so an extra field would fail the call.
      return {
        id: summary.id,
        title: summary.title,
        sessionId: summary.sessionId,
        chapters: summary.chapters,
        steps: summary.steps,
        checks: summary.checks,
      }
    },
  }))

  disposers.push(ctx.tools.register({
    name: 'tutorial_markdown',
    description: 'Use when you need the Markdown body of a tutorial draft saved by tutorial_draft, so you can paste it to the user or write it to a file with the write tool.',
    parameters: {
      type: 'object',
      properties: { id: { type: 'string', description: 'Tutorial id returned by tutorial_draft.' } },
      required: ['id'],
      additionalProperties: false,
    },
    output: {
      schema: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          title: { type: 'string' },
          bytes: { type: 'integer' },
          markdown: { type: 'string' },
        },
        required: ['id', 'title', 'bytes', 'markdown'],
        additionalProperties: false,
      },
      render(args, value) {
        return [{ type: 'text', text: value.markdown }]
      },
    },
    async execute(args) {
      const id = String(args?.id ?? '').trim()
      const tutorial = await store.get(id)
      if (tutorial === undefined) throw new Error(`tutorial not found: ${id}`)
      const markdown = renderMarkdown(tutorial)
      return { id, title: String(tutorial.title ?? id), bytes: Buffer.byteLength(markdown), markdown }
    },
  }))

  disposers.push(ctx.tools.register({
    name: 'tutorial_list',
    description: 'Use when the user asks which tutorials were already generated or saved, "我生成过哪些教程", or wants to reopen a saved tutorial by id.',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
    output: {
      schema: {
        type: 'object',
        properties: {
          tutorials: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                id: { type: 'string' },
                title: { type: 'string' },
                sessionId: { type: 'string' },
                savedAt: { type: 'integer' },
                steps: { type: 'integer' },
              },
              required: ['id', 'title', 'sessionId', 'savedAt', 'steps'],
              additionalProperties: false,
            },
          },
        },
        required: ['tutorials'],
        additionalProperties: false,
      },
      render(args, value) {
        if (value.tutorials.length === 0) return [{ type: 'text', text: '还没有保存过教程。' }]
        const lines = value.tutorials.map((entry) => `- ${entry.title}（${entry.id}）· ${entry.steps} 个步骤 · 会话 ${entry.sessionId}`)
        return [{ type: 'text', text: lines.join('\n') }]
      },
    },
    async execute() {
      const tutorials = await store.list()
      return {
        tutorials: tutorials.map((entry) => ({
          id: entry.id,
          title: entry.title,
          sessionId: entry.sessionId,
          savedAt: Math.round(entry.savedAt ?? 0),
          steps: entry.steps,
        })),
      }
    },
  }))

  return () => {
    for (const dispose of disposers) {
      try {
        dispose()
      } catch {
        // The fiber is already gone during shutdown.
      }
    }
  }
}

export function apply(ctx) {
  const store = new TutorialStore()

  ctx.effect(() => {
    const disposers = makeRoutes(ctx, store).map((route) => ctx.webServer.register(route))
    return () => {
      for (const dispose of disposers) {
        try {
          dispose()
        } catch {
          // The route fiber is already gone during shutdown.
        }
      }
    }
  }, 'session-tutorial: routes')

  ctx.effect(() => registerTools(ctx, store), 'session-tutorial: tools')
}

// Test seams: the extractor is pure and the route handlers run against a fake
// request/response, so both can be exercised without a running Host.
export { countChecks } from './lib/extract.js'
export { extractTutorial, isRenderableDraft, renderMarkdown, summarizeDraft, makeRoutes }
