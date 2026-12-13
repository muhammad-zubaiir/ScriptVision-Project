import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cancelGeneration, generateImages } from '../src/services/generationService.js'

test('cancel waits for an in-flight image enqueue and cancels its actual job', async (t) => {
  let session = { id: 'test-session', status: 'analyzed', scenes: [{ id: 'scene-1' }] }
  const storage = new Map([['scriptvision:access-token', 'test-account'], ['scriptvision:session', JSON.stringify(session)]])
  const previousStorage = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage')
  Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: { getItem: (key) => storage.get(key), setItem: (key, value) => storage.set(key, value), removeItem: (key) => storage.delete(key) } })
  t.after(() => {
    if (previousStorage) Object.defineProperty(globalThis, 'sessionStorage', previousStorage)
    else delete globalThis.sessionStorage
  })
  let acceptEnqueue
  const calls = []
  const json = (body) => new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } })
  t.mock.method(globalThis, 'fetch', async (url) => {
    calls.push(url)
    if (url.endsWith('/generation/images')) return new Promise((resolve) => { acceptEnqueue = resolve })
    if (url.endsWith('/jobs/test-job/cancel')) {
      session = { ...session, status: 'analyzed', imageJob: { ...session.imageJob, status: 'cancelled' } }
      return json({ job: session.imageJob })
    }
    if (url.endsWith('/generation')) return json({ session })
    throw new Error('Unexpected endpoint')
  })
  const controller = new AbortController()
  const generating = generateImages(undefined, controller.signal).catch((error) => error)
  const cancelling = cancelGeneration()
  assert.equal(calls.length, 1)
  session = { ...session, status: 'generating', imageJob: { id: 'test-job', status: 'queued' } }
  acceptEnqueue(json({ session, job: session.imageJob }))
  const cancelled = await cancelling
  assert.equal(cancelled.imageJob.status, 'cancelled')
  assert.equal(calls.filter((url) => url.endsWith('/jobs/test-job/cancel')).length, 1)
  controller.abort()
  await generating
})
