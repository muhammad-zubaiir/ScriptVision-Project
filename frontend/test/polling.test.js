import { test } from 'node:test'
import assert from 'node:assert/strict'
import { pollJob } from '../src/services/polling.js'

test('analysis failure messages and machine codes survive polling without quota relabeling', async () => {
  for (const [code, message] of [
    ['GROQ_INVALID_OUTPUT', 'Groq returned schema-invalid scene data.'],
    ['GROQ_CONTINUITY_SOURCE', 'Groq could not reliably match the visual continuity details to the script after bounded repair.'],
    ['GROQ_SCENE_COUNT', 'Choose Auto Scenes or reduce the manual count.'],
    ['GROQ_RATE_LIMIT', 'Groq returned HTTP 429.'],
    ['GROQ_RATE_RPM', 'Groq temporarily limited requests per minute (HTTP 429).'],
    ['GROQ_RATE_TPM', 'Groq temporarily limited tokens per minute (HTTP 429).'],
    ['GROQ_RATE_DAILY', 'Groq reported a daily limit (HTTP 429).'],
    ['GROQ_USAGE_LIMIT', 'Groq explicitly reported an account usage limit (HTTP 429).'],
    ['IMAGE_PROMPT_RATE_LIMIT', 'Groq rate-limited image-prompt preparation. Saved images are retained.'],
    ['GROQ_UNAVAILABLE', 'Groq is temporarily unavailable.'],
    ['WORKER_EXPIRED', 'Worker did not respond.'],
  ]) {
    let reads = 0
    await assert.rejects(pollJob(async () => {
      reads++
      return { job: { status: 'failed', error: message, errorCode: code } }
    }), (error) => error.code === code && error.message === message && error.jobStatus === 'failed')
    assert.equal(reads, 1)
  }
})

test('polling returns the completed job', async () => {
  let calls = 0
  const result = await pollJob(async () => ({ job: { status: ++calls === 2 ? 'completed' : 'processing' } }), { intervalMs: 1 })
  assert.equal(result.job.status, 'completed')
  assert.equal(calls, 2)
})

test('unmount abort stops future polling requests', async () => {
  const controller = new AbortController()
  let calls = 0
  await assert.rejects(pollJob(async () => {
    calls++
    return { job: { status: 'processing' } }
  }, { signal: controller.signal, intervalMs: 1, onUpdate: () => controller.abort() }), { name: 'AbortError' })
  await new Promise((resolve) => setTimeout(resolve, 10))
  assert.equal(calls, 1)
})

test('429 and temporary network failures retry, permanent errors do not', async () => {
  let calls = 0
  await pollJob(async () => {
    if (++calls === 1) throw Object.assign(new Error('Limited'), { status: 429, retryAfterMs: 1 })
    return { job: { status: 'completed' } }
  }, { intervalMs: 1 })
  assert.equal(calls, 2)
  calls = 0
  await assert.rejects(pollJob(async () => { calls++; throw Object.assign(new Error('Forbidden'), { status: 403 }) }), /Forbidden/)
  assert.equal(calls, 1)
})

test('terminal failure is surfaced and is never automatically re-enqueued', async () => {
  await assert.rejects(pollJob(async () => ({ job: { status: 'failed', error: 'Worker failed' } })), /Worker failed/)
})
