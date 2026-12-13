// Serialize mutations that share one server-side draft. Failures reach callers
// without poisoning the queue, so a later explicit save can still succeed.
export function createSerialQueue() {
  let tail = Promise.resolve()
  return (operation) => {
    const result = tail.then(operation)
    tail = result.catch(() => {})
    return result
  }
}
