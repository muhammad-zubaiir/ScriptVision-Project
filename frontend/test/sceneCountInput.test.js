import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createSceneCountInput } from '../src/services/sceneCountInput.js'
import { validSceneCount } from '../src/services/generationLimits.js'

function field(initial) {
  let value = initial
  const handlers = () => createSceneCountInput({ value, onChange: (next) => { value = next } })
  return { get value() { return value }, input: (text) => handlers().handleInput({ target: { value: text } }),
    blur: () => handlers().handleBlur(), step: (delta) => handlers().step(delta) }
}

test('manual count 5 can be cleared with deletion, stay empty on blur, then be replaced with 2', () => {
  const input = field(5)
  input.input('') // Backspace, Delete, or Ctrl+A then delete produces the same DOM value.
  assert.equal(input.value, '')
  input.blur()
  assert.equal(input.value, '', 'blur must not silently restore 1')
  assert.equal(validSceneCount(input.value), false, 'empty counts cannot be submitted')
  input.input('2')
  assert.equal(input.value, '2', 'typing preserves the raw editing value')
  input.blur()
  assert.equal(input.value, 2)
  assert.equal(validSceneCount(input.value), true)
})

test('select-all replacement and pasted counts are not parsed or clamped while editing', () => {
  const input = field(5)
  for (const value of ['20', '50', '1', '2', '02']) {
    input.input(value)
    assert.equal(input.value, value)
    input.blur()
    assert.equal(input.value, Number(value))
  }
})

test('empty, out-of-range and fractional values remain editable but fail submission validation', () => {
  const input = field(5)
  for (const value of ['', '0', '51', '-1', '1.5', 'invalid']) {
    input.input(value)
    assert.equal(input.value, value)
    input.blur()
    assert.equal(input.value, value, 'invalid values must not silently become valid counts')
    assert.equal(validSceneCount(input.value), false)
  }
})

test('step buttons work numerically after typed text and keep the 1–50 boundaries', () => {
  const input = field('5')
  input.step(1); assert.equal(input.value, 6, 'string input must not concatenate into 51')
  input.step(-1); assert.equal(input.value, 5)
  input.input('50'); input.step(1); assert.equal(input.value, 50)
  input.input('1'); input.step(-1); assert.equal(input.value, 1)
  input.input(''); input.step(1); assert.equal(input.value, 1)
})

test('disabled Auto input does not change the selection and Auto remains valid', () => {
  let value = 'auto'
  const input = createSceneCountInput({ value: '', disabled: true, onChange: (next) => { value = next } })
  input.handleInput({ target: { value: '' } }); input.handleBlur(); input.step(1)
  assert.equal(value, 'auto')
  assert.equal(validSceneCount(value), true)
})
