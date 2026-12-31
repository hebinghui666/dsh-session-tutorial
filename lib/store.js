/**
 * Tutorial storage.
 *
 * One JSON file per tutorial under `$DSH_HOME/session-tutorial/tutorials/`, so
 * a tutorial survives a Host restart and can be read, diffed or deleted
 * without a database. Writes are atomic (temp file + rename) and the newest
 * 200 are kept; a corrupt file is skipped rather than failing the listing.
 */
import { existsSync } from 'node:fs'
import { mkdir, readFile, readdir, rename, unlink, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'

const MAX_TUTORIALS = 200
const ID_PATTERN = /^tut-[a-z0-9-]{6,64}$/

/** Resolve the DSH home the way the rest of the plugin family does. */
export function resolveDshHome() {
  const raw = process.env.DSH_HOME
  if (typeof raw === 'string' && raw.trim().length > 0) {
    const trimmed = raw.trim()
    if (trimmed === '~') return homedir()
    if (trimmed.startsWith('~/') || trimmed.startsWith('~\\')) return join(homedir(), trimmed.slice(2))
    return resolve(trimmed)
  }
  return join(homedir(), '.dsh')
}

/** Last millisecond handed to an id, so two saves never sort out of order. */
let lastStamp = 0

/** A fresh id: sortable by time (millisecond precision), safe as a filename. */
export function newTutorialId(now = Date.now()) {
  const millis = Math.max(now, lastStamp + 1)
  lastStamp = millis
  const date = new Date(millis)
  const pad = (value) => String(value).padStart(2, '0')
  const stamp = `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}${String(date.getMilliseconds()).padStart(3, '0')}`
  const random = Math.random().toString(36).slice(2, 6)
  return `tut-${stamp}-${random}`
}

/** Whether one id is safe to turn into a path. */
export function isTutorialId(value) {
  return typeof value === 'string' && ID_PATTERN.test(value)
}

async function writeJsonAtomic(path, value) {
  const temp = `${path}.tmp-${process.pid}-${Date.now()}`
  await writeFile(temp, `${JSON.stringify(value)}\n`, 'utf8')
  await rename(temp, path)
}

export class TutorialStore {
  /** @param {string} [home] - DSH home; defaults to the live one. */
  constructor(home = resolveDshHome()) {
    this.root = join(home, 'session-tutorial')
    this.dir = join(this.root, 'tutorials')
    this.exportsDir = join(this.root, 'exports')
  }

  /** Save one draft, assigning its id when it has none. */
  async save(draft) {
    const id = isTutorialId(draft.id) ? draft.id : newTutorialId()
    const record = { ...draft, id, savedAt: Date.now() }
    await mkdir(this.dir, { recursive: true })
    await writeJsonAtomic(join(this.dir, `${id}.json`), record)
    await this.prune()
    return record
  }

  /** Read one tutorial, or undefined when it is absent or unreadable. */
  async get(id) {
    if (!isTutorialId(id)) return undefined
    try {
      const parsed = JSON.parse(await readFile(join(this.dir, `${id}.json`), 'utf8'))
      if (parsed === null || typeof parsed !== 'object') return undefined
      return parsed
    } catch {
      return undefined
    }
  }

  /** Remove one tutorial; true when a file was removed. */
  async remove(id) {
    if (!isTutorialId(id)) return false
    try {
      await unlink(join(this.dir, `${id}.json`))
      return true
    } catch {
      return false
    }
  }

  /** List saved tutorials, newest first, without their full step bodies. */
  async list(limit = 50) {
    let names = []
    try {
      names = await readdir(this.dir)
    } catch {
      return []
    }
    const ids = names
      .filter((name) => name.endsWith('.json'))
      .map((name) => name.slice(0, -'.json'.length))
      .filter((id) => isTutorialId(id))
      .sort()
      .reverse()
      .slice(0, Math.max(1, Math.min(200, limit)))
    const out = []
    for (const id of ids) {
      const tutorial = await this.get(id)
      if (tutorial === undefined) continue
      out.push({
        id,
        title: typeof tutorial.title === 'string' ? tutorial.title : id,
        sessionId: typeof tutorial.sessionId === 'string' ? tutorial.sessionId : '',
        savedAt: typeof tutorial.savedAt === 'number' ? tutorial.savedAt : tutorial.generatedAt ?? 0,
        chapters: tutorial.stats?.chapters ?? 0,
        steps: tutorial.stats?.steps ?? 0,
        checks: {
          pass: (tutorial.checks ?? []).filter((check) => check.status === 'pass').length,
          warn: (tutorial.checks ?? []).filter((check) => check.status === 'warn').length,
          fail: (tutorial.checks ?? []).filter((check) => check.status === 'fail').length,
        },
      })
    }
    return out
  }

  /** Write one export next to the store and return its path. */
  async exportFile(id, text, extension) {
    await mkdir(this.exportsDir, { recursive: true })
    const path = join(this.exportsDir, `${id}.${extension}`)
    await writeFile(path, text, 'utf8')
    return path
  }

  /** Keep the store bounded: the oldest files go first. */
  async prune() {
    let names = []
    try {
      names = await readdir(this.dir)
    } catch {
      return
    }
    const files = names.filter((name) => name.endsWith('.json')).sort()
    const excess = files.length - MAX_TUTORIALS
    if (excess <= 0) return
    for (const name of files.slice(0, excess)) {
      try {
        await unlink(join(this.dir, name))
      } catch {
        // A vanished file needs no pruning.
      }
    }
  }

  /** Whether the store directory exists yet. */
  exists() {
    return existsSync(this.dir)
  }
}
