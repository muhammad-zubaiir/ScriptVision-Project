import { test } from 'node:test'
import assert from 'node:assert/strict'
import { register } from 'node:module'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { generationPresentation } from '../src/services/generationPresentation.js'

register('./fixtures/jsxLoader.js', import.meta.url)
const { default: SceneThumbnail } = await import('../src/components/storyboard/SceneThumbnail.jsx')
const { default: Brand } = await import('../src/components/layout/Brand.jsx')
const { default: Loader } = await import('../src/components/common/Loader.jsx')
const { default: Button } = await import('../src/components/common/Button.jsx')
const render = (Component, props) => renderToStaticMarkup(createElement(Component, props))

test('normal branding keeps the logo while page loading uses a small accessible spinner without an animated logo or ring', () => {
  const mark = renderToStaticMarkup(createElement(MemoryRouter, null, createElement(Brand)))
  assert.match(mark, /scriptvision-logo\.png/)
  assert.match(mark, /ScriptVision home/)
  const loader = render(Loader, { message: 'Restoring saved project…' })
  assert.match(loader, /role="status"/)
  assert.match(loader, /spinner-border/)
  assert.doesNotMatch(loader, /sv-brand|scriptvision-logo|<svg|<img/)
  assert.match(loader, /Restoring saved project/)
})

test('waiting and active tiles differ and the active tile has an accessible spinner and visible status text', () => {
  const scene = { number: 2, imageStatus: 'pending' }
  const waiting = render(SceneThumbnail, { scene, animateWaiting: true })
  assert.match(waiting, /sv-thumb-waiting/); assert.match(waiting, /Waiting for generation/)
  assert.doesNotMatch(waiting, /Generating image|spinner-border/)
  const active = render(SceneThumbnail, { scene: { ...scene, imageStatus: 'generating' } })
  assert.match(active, /Generating image\.\.\./)
  assert.match(active, /spinner-border/); assert.match(active, /aria-busy="true"/)
  assert.match(active, /role="status"/)
})

for (const jobStatus of ['queued', 'failed', 'cancelled']) test(`${jobStatus} backend job never displays a false active spinner and retains completed images`, () => {
  const result = generationPresentation({ imageJob: { status: jobStatus }, scenes: [
    { number: 1, imageStatus: 'done', image: '/offline-saved.png' },
    { number: 2, imageStatus: 'generating' },
  ] })
  const image = render(SceneThumbnail, { scene: result.scenes[0], animateWaiting: result.waiting })
  assert.match(image, /src="\/offline-saved.png"/)
  assert.match(image, /sv-thumb-has-image/)
  const unresolved = render(SceneThumbnail, { scene: result.scenes[1], animateWaiting: result.waiting })
  assert.doesNotMatch(unresolved, /Generating image|spinner-border/)
})

test('pending/error regeneration retains the old image and unavailable or pending buttons are disabled', () => {
  const image = render(SceneThumbnail, { scene: { number: 1, image: '/offline-old.png', imageStatus: 'error' }, busy: true, busyLabel: 'Processing request…' })
  assert.match(image, /offline-old\.png/); assert.match(image, /Processing request/)
  for (const props of [{ disabled: true }, { loading: true, loadingText: 'Saving…' }]) {
    const button = render(Button, { children: 'Save', ...props })
    assert.match(button, /disabled=""/)
    if (props.loading) { assert.match(button, /aria-busy="true"/); assert.match(button, /Saving…/) }
  }
})
