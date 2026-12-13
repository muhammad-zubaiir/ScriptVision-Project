import { test } from 'node:test'
import assert from 'node:assert/strict'
import { normalizeScene } from '../src/services/sceneData.js'
import { saveScenePrompt, regenerateSceneImage, getViewing } from '../src/services/sceneService.js'
import { getSession } from '../src/services/generationService.js'

const json = (body) => new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } })
function setup(t, scene) {
  const board = { projectId: 'project', config: { name: 'Test', aspectRatio: '16:9' }, scenes: [scene] }
  const storage = new Map([['scriptvision:access-token', 'test-account'], ['scriptvision:viewing', JSON.stringify(board)],
    ['scriptvision:session', JSON.stringify({ id: 'session', scenes: [scene] })]])
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage')
  Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: {
    getItem: (key) => storage.get(key), setItem: (key, value) => storage.set(key, value), removeItem: (key) => storage.delete(key),
  } })
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'sessionStorage', previous)
    else delete globalThis.sessionStorage
  })
  return board
}

test('legacy scenes and cached sessions normalize without losing images or history', (t) => {
  const old = { id: 'scene', content: 'Legacy description', sceneNumber: 3, imagePrompt: 'Original prompt',
    characters: ['Maya'], location: 'Observatory', mood: 'Curious', image: 'https://example.test/old.png', imageHistory: [{ image: 'https://example.test/older.png' }] }
  setup(t, old)
  for (const next of [normalizeScene(old), getViewing().scenes[0], getSession().scenes[0]]) {
    assert.equal(next.number, 3); assert.equal(next.description, old.content); assert.equal(next.prompt, old.imagePrompt)
    assert.equal(next.image, old.image); assert.deepEqual(next.imageHistory, old.imageHistory)
    for (const key of ['characters', 'location', 'mood']) assert.equal(Object.hasOwn(next, key), false)
  }
  assert.equal(old.location, 'Observatory')
})

test('prompt save sends only the latest prompt and subsequent regeneration preserves the previous image on failure', async (t) => {
  const scene = { id: 'scene', number: 1, description: 'Keep this description.', prompt: 'Old prompt', image: 'https://example.test/old.png', imageHistory: [], revision: 0 }
  const board = setup(t, scene)
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push({ url, method: options.method })
    if (url.endsWith('/scenes/scene') && options.method === 'PATCH') {
      assert.deepEqual(JSON.parse(options.body), { prompt: 'Latest edited prompt.' })
      scene.prompt = 'Latest edited prompt.'; scene.revision++
      return json({ scene })
    }
    if (url.endsWith('/regenerate-image')) {
      assert.equal(scene.prompt, 'Latest edited prompt.')
      assert.equal(scene.revision, 1)
      return json({ job: { id: 'job' } })
    }
    if (url.endsWith('/workspace/jobs/job')) return json({ job: { id: 'job', status: 'failed', error: 'Upload failed.' } })
    if (url.endsWith('/storyboard')) return json(board)
    assert.fail('Unexpected network request')
  })
  await saveScenePrompt('scene', '  Latest edited prompt.  ')
  await assert.rejects(regenerateSceneImage('scene'), /Upload failed/)
  assert.equal(calls[0].method, 'PATCH')
  assert.equal(calls[1].method, 'POST')
  assert.equal(getViewing().scenes[0].image, 'https://example.test/old.png')
  assert.equal(getViewing().scenes[0].description, 'Keep this description.')
  assert.deepEqual(getViewing().scenes[0].imageHistory, [])
})

test('empty or oversized editor prompts fail before any API request', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => assert.fail('must not fetch'))
  for (const prompt of ['', '   ', 'x'.repeat(2001)]) await assert.rejects(saveScenePrompt('scene', prompt), /prompt is required/)
})
