// Presentation only: no timers or events here enqueue/retry/cancel API work.
export function createPendingFeedback({ delayMs = 180, setTimer = setTimeout, clearTimer = clearTimeout } = {}) {
  const pending = new Set(), listeners = new Set()
  let visible = false, timer
  const publish = (next) => {
    if (visible === next) return
    visible = next
    listeners.forEach((listener) => listener())
  }
  const reset = () => { pending.forEach((entry) => entry.detach?.()); pending.clear(); clearTimer(timer); timer = undefined; publish(false) }
  return {
    subscribe: (listener) => { listeners.add(listener); return () => listeners.delete(listener) },
    getSnapshot: () => visible,
    reset,
    begin({ signal } = {}) {
      if (signal?.aborted) return () => {}
      const entry = {}
      const end = () => {
        entry.detach?.()
        if (!pending.delete(entry)) return
        if (!pending.size) { clearTimer(timer); timer = undefined; publish(false) }
      }
      entry.detach = () => signal?.removeEventListener('abort', end)
      signal?.addEventListener('abort', end, { once: true })
      pending.add(entry)
      if (pending.size === 1) timer = setTimer(() => { timer = undefined; if (pending.size) publish(true) }, delayMs)
      return end
    },
  }
}

export const pendingFeedback = createPendingFeedback()

export function createActionFeedback({ feedback = pendingFeedback, onPending = () => {} } = {}) {
  let active
  return {
    isPending: () => Boolean(active),
    run(action) {
      if (active) return active.promise
      const result = action()
      if (!result || typeof result.then !== 'function') return result
      const current = { promise: Promise.resolve(result), end: feedback.begin() }
      active = current
      onPending(true)
      const finish = () => {
        current.end()
        if (active !== current) return
        active = undefined
        onPending(false)
      }
      current.promise.then(finish, finish)
      return current.promise
    },
    cancel() { active?.end(); active = undefined }, // unmount clears UI, not the underlying action
  }
}
