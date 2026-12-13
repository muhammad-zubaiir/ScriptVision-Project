import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createSerialQueue } from '../src/services/serialQueue.js'

test('autosaves finish in order before a generation start clears the draft', async () => {
  const enqueue = createSerialQueue()
  let release
  const gate = new Promise((resolve) => { release = resolve })
  const writes = []
  const oldSave = enqueue(async () => { await gate; writes.push('old') })
  const newSave = enqueue(async () => { writes.push('new') })
  const start = enqueue(async () => { writes.push('start-and-clear') })
  await Promise.resolve()
  assert.deepEqual(writes, [])
  release()
  await Promise.all([oldSave, newSave, start])
  assert.deepEqual(writes, ['old', 'new', 'start-and-clear'])
})

test('failed autosave is visible to the caller and a later save can recover', async () => {
  const enqueue = createSerialQueue()
  const failed = enqueue(async () => { throw new Error('Offline') })
  const retry = enqueue(async () => 'saved')
  await assert.rejects(failed, /Offline/)
  assert.equal(await retry, 'saved')
})
