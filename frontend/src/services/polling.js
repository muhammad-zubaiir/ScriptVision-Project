export function abortableDelay(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new DOMException('Aborted', 'AbortError'))
    const onAbort = () => { clearTimeout(timer); reject(new DOMException('Aborted', 'AbortError')) }
    const timer = setTimeout(() => { signal?.removeEventListener('abort', onAbort); resolve() }, ms)
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

export async function pollJob(read, { signal, onUpdate, timeoutMs = 30 * 60 * 1000, intervalMs = 3000 } = {}) {
  const started = Date.now()
  let failures = 0
  while (Date.now() - started < timeoutMs) {
    signal?.throwIfAborted()
    let value
    try { value = await read(signal); failures = 0 } catch (error) {
      if (error.name === 'AbortError') throw error
      if (error.status !== 429 && error.status < 500) throw error
      if (++failures > 8) throw error
      await abortableDelay(Math.min(60000, error.retryAfterMs || intervalMs * 2 ** failures), signal)
      continue
    }
    signal?.throwIfAborted()
    onUpdate?.(value)
    const job = value.job
    if (!job) throw new Error('The generation job is no longer available. Reopen the project.')
    if (job.status === 'completed') return value
    if (['failed', 'cancelled'].includes(job.status)) throw Object.assign(new Error(job.error || `Job ${job.status}.`), { code: job.errorCode || '', jobStatus: job.status })
    await abortableDelay(intervalMs, signal)
  }
  throw new Error('The job is still saved. Reopen the project to check progress; it has not been cancelled.')
}
