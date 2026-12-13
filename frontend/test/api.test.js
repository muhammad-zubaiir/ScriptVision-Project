import { test } from 'node:test'
import assert from 'node:assert/strict'
import { apiRequest, getAccessToken } from '../src/services/api.js'

test('late responses cannot overwrite or log out a newly signed-in account', async (t) => {
  const storage = new Map([['scriptvision:access-token', 'old-test-account']])
  const previousStorage = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage')
  Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: { getItem: (key) => storage.get(key), removeItem: (key) => storage.delete(key) } })
  t.after(() => {
    if (previousStorage) Object.defineProperty(globalThis, 'sessionStorage', previousStorage)
    else delete globalThis.sessionStorage
  })
  let release
  t.mock.method(globalThis, 'fetch', () => new Promise((resolve) => { release = resolve }))
  const pending = apiRequest('/workspace/draft')
  storage.set('scriptvision:access-token', 'new-test-account')
  release(new Response(JSON.stringify({ message: 'Old account expired' }), { status: 401 }))
  await assert.rejects(pending, (error) => error.status === 409)
  assert.equal(getAccessToken(), 'new-test-account')
})

test('abort errors are preserved so unmounted views do not retry requests', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => { throw new DOMException('Aborted', 'AbortError') })
  await assert.rejects(apiRequest('/workspace/generation'), { name: 'AbortError' })
})
