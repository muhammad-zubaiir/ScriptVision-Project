import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createPendingFeedback, createActionFeedback, pendingFeedback } from '../src/services/pendingFeedback.js'
import { generationPresentation } from '../src/services/generationPresentation.js'
import { apiRequest } from '../src/services/api.js'

function clock() {
  const timers = new Map()
  let next = 0
  return { setTimer: (fn) => { timers.set(++next, fn); return next }, clearTimer: (id) => timers.delete(id),
    reveal: () => { const callbacks = [...timers.values()]; timers.clear(); callbacks.forEach((fn) => fn()) },
    get count() { return timers.size } }
}
const deferred = () => { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no }); return { promise, resolve, reject } }

test('fast navigation/actions do not flash a loader; slow pending work reveals it and completion hides immediately', () => {
  const time = clock(), feedback = createPendingFeedback(time)
  const end = feedback.begin()
  assert.equal(feedback.getSnapshot(), false)
  end(); time.reveal()
  assert.equal(feedback.getSnapshot(), false)
  const finish = feedback.begin(); time.reveal()
  assert.equal(feedback.getSnapshot(), true)
  finish()
  assert.equal(feedback.getSnapshot(), false)
  assert.equal(time.count, 0)
})

test('overlapping actions, abort and route changes cannot leave a spinner stuck or hide a newer action', () => {
  const time = clock(), feedback = createPendingFeedback(time), controller = new AbortController()
  const first = feedback.begin(), second = feedback.begin({ signal: controller.signal })
  time.reveal(); first()
  assert.equal(feedback.getSnapshot(), true)
  controller.abort()
  assert.equal(feedback.getSnapshot(), false)
  const old = feedback.begin(); feedback.reset()
  const current = feedback.begin(); time.reveal(); old(); second()
  assert.equal(feedback.getSnapshot(), true)
  current()
  assert.equal(feedback.getSnapshot(), false)
  feedback.begin({ signal: controller.signal }); time.reveal()
  assert.equal(feedback.getSnapshot(), false)
})

for (const outcome of ['success', 'failure', 'cancel']) test(`button feedback prevents duplicate clicks and clears on ${outcome}`, async () => {
  const time = clock(), feedback = createPendingFeedback(time), pending = [], task = deferred()
  const action = createActionFeedback({ feedback, onPending: (value) => pending.push(value) })
  let calls = 0
  const run = () => { calls++; return task.promise }
  assert.equal(action.run(run), action.run(run))
  assert.equal(calls, 1); assert.equal(action.isPending(), true)
  time.reveal(); assert.equal(feedback.getSnapshot(), true)
  if (outcome === 'cancel') action.cancel()
  if (outcome === 'failure') task.reject(new Error('Offline failure'))
  else task.resolve('done')
  await Promise.resolve()
  assert.equal(action.isPending(), false)
  assert.equal(feedback.getSnapshot(), false)
  assert.equal(pending[0], true)
  if (outcome !== 'cancel') assert.equal(pending.at(-1), false)
})

test('instant click handlers and synchronous errors create no fake pending navigation', () => {
  const time = clock(), feedback = createPendingFeedback(time), action = createActionFeedback({ feedback })
  assert.equal(action.run(() => 'navigated'), 'navigated')
  assert.throws(() => action.run(() => { throw new Error('handler failed') }))
  time.reveal()
  assert.equal(action.isPending(), false); assert.equal(feedback.getSnapshot(), false)
})

test('unmount cancellation ignores an old promise settling after a newer action starts', async () => {
  const time = clock(), feedback = createPendingFeedback(time), action = createActionFeedback({ feedback })
  const old = deferred(), current = deferred()
  action.run(() => old.promise); action.cancel(); action.run(() => current.promise)
  time.reveal(); old.resolve(); await Promise.resolve()
  assert.equal(action.isPending(), true); assert.equal(feedback.getSnapshot(), true)
  current.resolve(); await Promise.resolve()
  assert.equal(action.isPending(), false); assert.equal(feedback.getSnapshot(), false)
})

test('only confirmed processing scene status claims generation; completed images and exact backend progress stay intact', () => {
  const saved = { id: 'done', number: 1, imageStatus: 'done', image: '/offline-original.png' }
  const session = { status: 'generating', imageJob: { status: 'processing', progress: 37 }, scenes: [saved,
    { id: 'active', number: 2, imageStatus: 'generating' }, { id: 'pending', number: 3, imageStatus: 'pending' }] }
  const view = generationPresentation(session)
  assert.equal(view.active.number, 2); assert.equal(view.description, 'Generating image...')
  assert.equal(view.progress, 37); assert.equal(view.scenes[0], saved); assert.equal(view.waiting, true)
  for (const status of ['queued', 'failed', 'cancelled']) {
    const next = generationPresentation({ ...session, imageJob: { status, progress: 37 } })
    assert.equal(next.active, null)
    assert.equal(next.scenes.some((s) => s.imageStatus === 'generating'), false)
    assert.equal(next.scenes[0].image, saved.image)
  }
  assert.equal(generationPresentation(session, true).active, null)
  assert.equal(generationPresentation(session, true).waiting, false)
  assert.equal(generationPresentation({ scenes: session.scenes }).progress, 0)
  assert.equal(generationPresentation({ scenes: session.scenes }).active, null)
  const oldImage = generationPresentation({ imageJob: { status: 'cancelled' }, scenes: [{ number: 2, imageStatus: 'generating', image: '/previous-version.png' }] })
  assert.equal(oldImage.scenes[0].image, '/previous-version.png')
  assert.equal(oldImage.scenes[0].imageStatus, 'error', 'an old image is preserved without claiming the cancelled replacement completed')
})

test('API feedback is observational, ends on success/error and does not track polling/autosave', async (t) => {
  let starts = 0, ends = 0
  t.mock.method(pendingFeedback, 'begin', () => { starts++; return () => { ends++ } })
  t.mock.method(globalThis, 'fetch', async (url) => url.endsWith('/failure')
    ? Response.json({ message: 'Offline rejection', code: 'EXPECTED' }, { status: 429, headers: { 'retry-after': '12' } })
    : Response.json({ ok: true }))
  assert.deepEqual(await apiRequest('/projects'), { ok: true })
  await assert.rejects(apiRequest('/failure'), { code: 'EXPECTED', status: 429, retryAfterMs: 12000 })
  await apiRequest('/workspace/generation')
  await apiRequest('/workspace/jobs/offline')
  await apiRequest('/workspace/draft', { method: 'PUT', body: { script: 'offline' } })
  assert.equal(starts, 2); assert.equal(ends, 2)
})
