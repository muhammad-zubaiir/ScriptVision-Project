// Backend snapshots are the only authority for generation status/progress.
export function generationPresentation(session, interrupted = false) {
  const job = session?.imageJob
  const working = !interrupted && ['queued', 'processing'].includes(job?.status)
  const scenes = (session?.scenes || []).map((scene) => {
    if (scene.imageStatus !== 'generating' || (!interrupted && job?.status === 'processing')) return scene
    return { ...scene, imageStatus: ['failed', 'cancelled'].includes(job?.status) ? 'error' : 'pending' }
  })
  const active = working && job.status === 'processing' ? scenes.find((s) => s.imageStatus === 'generating') : null
  const finished = ['images-complete', 'complete'].includes(session?.status)
  return { scenes, active, waiting: working, finished,
    progress: Number.isFinite(job?.progress) ? Math.max(0, Math.min(100, job.progress)) : 0,
    title: finished ? 'Preparing your storyboard…' : active ? `Scene ${active.number} of ${scenes.length}`
      : interrupted || ['failed', 'cancelled'].includes(job?.status) ? 'Generation paused'
        : job?.status === 'queued' ? 'Queued for generation' : 'Waiting for a worker update',
    description: finished ? 'All images generated' : active ? 'Generating image...'
      : interrupted ? 'Your saved images are preserved. Check the error before retrying.'
        : working ? 'Waiting scenes will begin when the worker confirms them.' : 'Your completed images remain available.',
  }
}
