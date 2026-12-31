/**
 * Dev tool: extract a tutorial from one on-disk session log without a Host.
 *
 * Session logs are multi-frame zstd containers; Node's one-shot decompressor
 * only returns the first frame, so this scans for frame magic and decodes each
 * frame separately. Frames that fail to decode are skipped (a false magic hit
 * inside compressed data), which is safe because a real frame always decodes.
 *
 * Usage:
 *   node scripts/extract-from-log.mjs <session-dir-or-log> [--steps N] [--focus last-turn] [--json]
 */
import { readFileSync, statSync } from 'node:fs'
import { basename, join } from 'node:path'
import { zstdDecompressSync } from 'node:zlib'
import { extractTutorial, renderMarkdown, countChecks } from '../lib/extract.js'

const FRAME_MAGIC = Buffer.from([0x28, 0xb5, 0x2f, 0xfd])

function resolveLog(target) {
  const stat = statSync(target)
  if (stat.isDirectory()) return join(target, 'session.v4.jsonl.zstd')
  return target
}

/** Decode every zstd frame of a session log into one JSONL text. */
function decodeLog(path) {
  const buffer = readFileSync(path)
  const chunks = []
  let offset = 0
  while (offset < buffer.length) {
    const found = buffer.indexOf(FRAME_MAGIC, offset)
    if (found === -1) break
    try {
      chunks.push(zstdDecompressSync(buffer.subarray(found)).toString('utf8'))
      offset = found + FRAME_MAGIC.length
    } catch {
      offset = found + FRAME_MAGIC.length
    }
  }
  return chunks.join('')
}

function parseLog(path) {
  const lines = decodeLog(path).split('\n').filter((line) => line.trim() !== '')
  let header = null
  const events = []
  for (const line of lines) {
    let parsed
    try {
      parsed = JSON.parse(line)
    } catch {
      continue
    }
    if (parsed?.type === 'session') {
      header = { id: parsed.id, createdAt: parsed.createdAt, cwd: parsed.cwd, agentPreset: parsed.agentPreset }
      continue
    }
    if (typeof parsed?.type === 'string') events.push(parsed)
  }
  return { header, events }
}

function argOf(argv, flag, fallback) {
  const index = argv.indexOf(flag)
  return index === -1 ? fallback : argv[index + 1]
}

const target = process.argv[2]
if (target === undefined) {
  console.error('usage: node scripts/extract-from-log.mjs <session-dir-or-log> [--steps N] [--focus all|last-turn] [--json]')
  process.exit(2)
}
const { header, events } = parseLog(resolveLog(target))
if (header === null) {
  console.error('no session header in this log')
  process.exit(1)
}
const draft = extractTutorial({
  header,
  events,
  options: {
    maxStepsPerChapter: Number(argOf(process.argv, '--steps', 8)),
    focus: argOf(process.argv, '--focus', 'all'),
  },
})

if (process.argv.includes('--json')) {
  console.log(JSON.stringify({ draft, markdown: renderMarkdown(draft) }, null, 2))
} else {
  const counts = countChecks(draft.checks)
  console.log(`session: ${header.id} (${basename(resolveLog(target))})`)
  console.log(`events: ${events.length} · chapters: ${draft.stats.chapters} · steps: ${draft.stats.steps} · commands: ${draft.stats.commands} · edits: ${draft.stats.edits}`)
  console.log(`checks: pass ${counts.pass} / warn ${counts.warn} / fail ${counts.fail} / unknown ${counts.unknown}`)
  for (const check of draft.checks) console.log(`  [${check.status}] ${check.label} — ${check.detail}`)
  console.log('--- markdown ---')
  const markdown = renderMarkdown(draft)
  const lines = markdown.split('\n')
  console.log(lines.slice(0, 120).join('\n'))
  if (lines.length > 120) console.log(`… (${lines.length - 120} more lines)`)
}
