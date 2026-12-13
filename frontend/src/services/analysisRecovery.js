export function missingAnalysisScenes(session) {
  const count = session?.analysisRecovery?.count
  if (!Number.isInteger(count) || count < 1 || count > 50) return []
  const ready = new Set((session.scenes || []).map((scene) => scene.number))
  return Array.from({ length: count }, (_, i) => i + 1).filter((n) => !ready.has(n))
}

export function analysisRunning(session) {
  return ['queued', 'processing'].includes(session?.analysisJob?.status)
}
