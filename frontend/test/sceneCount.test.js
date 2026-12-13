import { test } from 'node:test'
import assert from 'node:assert/strict'
import { MAX_SCENES, validSceneCount } from '../src/services/generationLimits.js'

test('scene selection accepts Auto and manual 1–50, rejects out-of-range or malformed counts', () => {
  assert.equal(MAX_SCENES, 50)
  for (const value of ['auto', 1, 2, 8, 20, 30, 50, '50']) assert.equal(validSceneCount(value), true)
  for (const value of [0, 51, -1, true, null, '', 'invalid', 1.5]) assert.equal(validSceneCount(value), false)
})
