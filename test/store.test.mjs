import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { TutorialStore, isTutorialId, newTutorialId } from '../lib/store.js'

function draft(title) {
  return {
    version: 1,
    sessionId: 'session-test',
    title,
    goal: 'g',
    chapters: [],
    sources: [],
    stats: { chapters: 0, steps: 0 },
    checks: [{ id: 'goal', status: 'pass', label: 'x', detail: 'y' }],
  }
}

test('ids are path-safe and time-sortable', () => {
  const id = newTutorialId(1_700_000_000_000)
  assert.match(id, /^tut-\d{8}-\d{9}-[a-z0-9]{4}$/)
  assert.equal(isTutorialId(id), true)
  assert.equal(isTutorialId('../etc/passwd'), false)
  assert.equal(isTutorialId(''), false)
})

test('store saves, lists, reads and removes tutorials', async () => {
  const home = await mkdtemp(join(tmpdir(), 'dsh-tutorial-'))
  try {
    const store = new TutorialStore(home)
    const first = await store.save(draft('第一篇'))
    assert.equal(isTutorialId(first.id), true)
    assert.equal(typeof first.savedAt, 'number')
    const second = await store.save(draft('第二篇'))

    const listed = await store.list()
    assert.equal(listed.length, 2)
    assert.equal(listed[0].title, '第二篇')
    assert.equal(listed[0].steps, 0)

    const loaded = await store.get(first.id)
    assert.equal(loaded.title, '第一篇')
    assert.equal(await store.get('../nope'), undefined)

    const path = await store.exportFile(first.id, '# hello\n', 'md')
    assert.ok(path.endsWith(`${first.id}.md`))

    assert.equal(await store.remove(first.id), true)
    assert.equal(await store.get(first.id), undefined)
    assert.equal(await store.remove(second.id), true)
    assert.equal((await store.list()).length, 0)
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})
