import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import Alert from '../components/common/Alert'
import Button from '../components/common/Button'
import Loader from '../components/common/Loader'
import ProgressBar from '../components/common/ProgressBar'
import GenerationProgress from '../components/storyboard/GenerationProgress'
import SceneThumbnail from '../components/storyboard/SceneThumbnail'
import { useToast } from '../components/common/Toast'
import { generationPresentation } from '../services/generationPresentation'
import {
  STYLE_LABELS,
  cancelGeneration,
  completeImageGeneration,
  generateImages,
  getSession,
  refreshSession,
} from '../services/generationService'

/**
 * Image generation is queued in the backend. The AI/image worker
 * reports progress while the page polls the persistent job state.
 */
function ImageGeneration() {
  const navigate = useNavigate()
  const toast = useToast()

  const [session, setSession] = useState(() => getSession())
  const [ready] = useState(() => {
    const current = getSession()
    return Boolean(current?.scenes?.length && current.status !== 'complete')
  })
  const [error, setError] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [operation, setOperation] = useState(() => ready ? 'checking' : null)
  const [cancelling, setCancelling] = useState(false)
  const runPending = useRef(false)
  const cancelPending = useRef(false)

  /* ---------- guard: is there anything to generate? ---------- */
  useEffect(() => {
    const current = getSession()
    if (!current || !Array.isArray(current.scenes) || current.scenes.length === 0) {
      navigate('/create-project', { replace: true })
      return
    }
    // Only a genuinely completed previous run jumps to its
    // storyboard. A new/in-progress run proceeds here — stale
    // projectId data can no longer bounce a new run to an old board.
    if (current.status === 'complete' && current.projectId) {
      navigate(`/storyboard/${current.projectId}`, { replace: true })
      return
    }
  }, [navigate])

  /* ---------- the generation loop ---------- */
  useEffect(() => {
    if (!ready) return undefined

    let cancelled = false
    const controller = new AbortController()

    const run = async () => {
      runPending.current = true
      setOperation('checking')
      try {
        const current = await refreshSession(controller.signal)
        if (cancelled) return
        setSession(current)
        if (current?.status === 'image-generation-failed' && attempt === 0) {
          setError(current.imageJob?.error || 'Image generation failed. Review the saved images before retrying.')
          return
        }
        if (current?.status === 'complete' && current.projectId) {
          navigate(`/storyboard/${current.projectId}`, { replace: true })
          return
        }
        setError(false)
        setOperation('tracking')
        const generated = await generateImages((next) => {
          if (!cancelled) setSession(next)
        }, controller.signal, attempt > 0)
        if (cancelled) return
        setSession(generated)
        setOperation('saving')
        const completed = await completeImageGeneration()
        if (cancelled) return
        setSession(completed)
        toast.success('Storyboard generated.')
        navigate(`/storyboard/${completed.projectId}`)
      } catch (generationError) {
        if (cancelled) return
        setError(generationError.message || true)
      } finally {
        if (!cancelled) { runPending.current = false; setOperation(null) }
      }
    }

    run()

    return () => {
      cancelled = true
      controller.abort()
    }
  }, [ready, attempt, navigate, toast])

  /* ---------- derived values ---------- */

  const presentation = generationPresentation(session, Boolean(error) || operation === 'checking')
  const scenes = presentation.scenes
  const total = scenes.length
  const finishing = presentation.finished
  const percent = presentation.progress
  const ratioCss = (session?.config.aspectRatio || '16:9').replace(':', ' / ')

  /* ---------- actions ---------- */

  const handleCancel = async () => {
    if (cancelPending.current) return
    cancelPending.current = true
    setCancelling(true)
    try {
      const current = await cancelGeneration()
      toast.info(current?.imageJob?.status === 'completed' ? 'Generation already finished.' : 'Generation cancelled.')
      navigate(current?.status === 'complete' ? `/storyboard/${current.projectId}` : '/scene-review')
    } catch (failure) { toast.error(failure.message || 'Could not cancel generation.') }
    finally { cancelPending.current = false; setCancelling(false) }
  }

  const handleRetry = () => {
    if (runPending.current || cancelPending.current) return
    runPending.current = true
    setError(false)
    setOperation('checking')
    setAttempt((current) => current + 1)
  }

  /* ---------- render ---------- */

  if (!session) {
    return <Loader message="Preparing generation…" />
  }

  return (
    <div>
      <div className="mb-4">
        <h1 className="sv-page-title sv-heading-sm mb-1">
          Creating Your <span className="sv-accent">Storyboard</span>
        </h1>
        <p className="sv-small sv-text-muted mb-2">{session.config.name}</p>
        <div className="sv-chip-row">
          <span className="sv-chip">{STYLE_LABELS[session.config.style] || session.config.style}</span>
          <span className="sv-chip">{session.config.aspectRatio}</span>
          <span className="sv-chip">{total} scenes</span>
        </div>
      </div>

      {error && (
        <Alert
          variant="error"
          title="Image generation failed."
          actionLabel="Retry"
          onAction={operation || cancelling ? undefined : handleRetry}
          className="mb-4"
        >
          {typeof error === 'string' ? error : 'Some images could not be generated. Your completed images are saved.'}
        </Alert>
      )}

      <div className="row g-4">
        {/* ---------- Progress panel ---------- */}
        <div className="col-lg-5">
          <section className="card p-4">
            <p className="sv-section-title mb-1" aria-live="polite">
              {operation === 'checking' ? 'Checking generation status…' : presentation.title}
            </p>
            <p className="sv-caption mb-3">
              {presentation.description}
            </p>

            <ProgressBar value={percent} label="Storyboard generation progress" className="mb-4" />

            <GenerationProgress scenes={scenes} />
            {operation === 'saving' && <Loader message="Saving your storyboard…" className="sv-loader-inline" />}

            <div className="d-flex flex-wrap gap-2 mt-4">
              {!finishing && (
                <Button variant="ghost" size="sm" icon="bi-x-lg" onClick={handleCancel} loading={cancelling} loadingText="Cancelling…">
                  Cancel Generation
                </Button>
              )}
              {error && (
                <Button variant="secondary" size="sm" icon="bi-arrow-repeat" onClick={handleRetry} disabled={Boolean(operation) || cancelling}>
                  Retry
                </Button>
              )}
            </div>
          </section>
        </div>

        {/* ---------- Preview grid ---------- */}
        <div className="col-lg-7">
          <div className="row g-3">
            {scenes.map((scene) => (
              <div className="col-12 col-sm-6" key={scene.id}>
                <SceneThumbnail scene={scene} ratio={ratioCss} animateWaiting={presentation.waiting} />
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}

export default ImageGeneration
