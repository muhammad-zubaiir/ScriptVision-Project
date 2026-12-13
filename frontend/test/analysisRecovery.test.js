import { test } from 'node:test'
import assert from 'node:assert/strict'
import { missingAnalysisScenes, analysisRunning } from '../src/services/analysisRecovery.js'
import { analyzeScript, waitForAnalysis, getSession, completeAnalysis } from '../src/services/generationService.js'

const scene = (n) => ({ id: `scene-${n}`, number: n, order: n - 1, description: `Scene ${n} description`, prompt: `Prompt ${n}` })
const json = (value) => new Response(JSON.stringify(value), { headers: { 'content-type': 'application/json' } })
function setup(t, session) {
  const storage = new Map([['scriptvision:access-token', 'offline-account'], ['scriptvision:session', JSON.stringify(session)]])
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage')
  Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: {
    getItem: (key) => storage.get(key), setItem: (key, value) => storage.set(key, value), removeItem: (key) => storage.delete(key),
  } })
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'sessionStorage', previous)
    else delete globalThis.sessionStorage
  })
}

for (const count of [5, 20, 50]) test(`${count}-scene partial review preserves numbering and never becomes successful from a cache update`, async (t) => {
  const scenes = Array.from({ length: count }, (_, i) => scene(i + 1)).filter((s) => s.number !== 3)
  const partial = { id: 'session', status: 'analysis-partial', scenes, analysisRecovery: { count }, analysisJob: { id: 'job', status: 'failed' } }
  setup(t, partial)
  assert.deepEqual(missingAnalysisScenes(getSession()), [3])
  assert.equal(analysisRunning(getSession()), false)
  await completeAnalysis(scenes)
  assert.equal(getSession().status, 'analysis-partial')
  assert.equal(getSession().scenes.at(-1).number, count)
})

test('partial analysis surfaces the actual failure, saves successes, then explicit retry restores missing scenes', async (t) => {
  const original = { id: 'session', config: { sceneCount: 5 }, scenes: [], status: 'draft' }
  setup(t, original)
  let retry = false
  const calls = []
  const saved = { ...original, status: 'analysis-partial', scenes: [scene(1), scene(2), scene(4), scene(5)], analysisRecovery: { count: 5 },
    analysisJob: { id: 'first', status: 'failed', errorCode: 'GROQ_INVALID_OUTPUT', error: 'Scene prompt recovery exhausted.' } }
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push({ url, method: options.method })
    if (url.endsWith('/workspace/generation/analyze')) {
      assert.equal(JSON.parse(options.body).sessionId, 'session')
      return json({ session: { ...(retry ? saved : original), status: 'analyzing' }, job: { id: retry ? 'second' : 'first' } })
    }
    assert.ok(url.endsWith('/workspace/generation'))
    return json({ session: retry ? { ...saved, status: 'analyzed', scenes: [saved.scenes[0], scene(2), scene(3), scene(4), scene(5)],
      analysisJob: { id: 'second', status: 'completed' } } : saved })
  })
  await assert.rejects(analyzeScript(original.config), { code: 'GROQ_INVALID_OUTPUT' })
  assert.equal(getSession().scenes.length, 4)
  assert.deepEqual(missingAnalysisScenes(getSession()), [3])
  saved.scenes[0].prompt = 'User edited prompt that must survive retry'
  retry = true
  const recovered = await analyzeScript(original.config)
  assert.equal(recovered.length, 5)
  assert.equal(getSession().scenes[0].prompt, saved.scenes[0].prompt)
  assert.deepEqual(missingAnalysisScenes(getSession()), [])
  assert.equal(calls.filter((c) => c.method === 'POST').length, 2, 'one initial enqueue and one explicit retry')
})

test('reopening an active partial project only polls its existing job and never enqueues a duplicate', async (t) => {
  const session = { id: 'session', status: 'analyzing', scenes: [scene(1)], analysisRecovery: { count: 5 }, analysisJob: { id: 'existing', status: 'processing' } }
  setup(t, session)
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push(options.method)
    assert.ok(url.endsWith('/workspace/generation'))
    return json({ session: { ...session, status: 'analysis-partial', analysisJob: { ...session.analysisJob, status: 'failed', error: 'Saved partial results' } } })
  })
  await assert.rejects(waitForAnalysis(), /Saved partial results/)
  assert.deepEqual(calls, ['GET'])
  assert.equal(getSession().scenes[0].number, 1)
})

test('zero ready scenes still report the requested slots without inventing placeholder scenes', async (t) => {
  setup(t, { id: 'session', status: 'analysis-partial', scenes: [], analysisRecovery: { count: 5 }, analysisJob: { id: 'job', status: 'failed' } })
  assert.deepEqual(missingAnalysisScenes(getSession()), [1, 2, 3, 4, 5])
  await completeAnalysis([])
  assert.equal(getSession().status, 'analysis-partial')
  assert.deepEqual(getSession().scenes, [])
})
