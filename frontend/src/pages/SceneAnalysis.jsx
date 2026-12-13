import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import Alert from '../components/common/Alert'
import Button from '../components/common/Button'
import Loader from '../components/common/Loader'
import ProgressBar from '../components/common/ProgressBar'
import {
  STYLE_LABELS,
  analyzeScript,
  completeAnalysis,
  getSession,
  returnToScript,
} from '../services/generationService'
import { missingAnalysisScenes } from '../services/analysisRecovery'

const ANALYSIS_STEPS = [
  { icon: 'bi-book', label: 'Reading script' },
  { icon: 'bi-list-check', label: 'Identifying scenes' },
  { icon: 'bi-people', label: 'Establishing visual consistency' },
  { icon: 'bi-geo-alt', label: 'Describing story settings' },
  { icon: 'bi-emoji-neutral', label: 'Describing actions and atmosphere' },
  { icon: 'bi-magic', label: 'Preparing scene prompts' },
]

const FINISH_BEAT_MS = 400

function freshSteps() {
  return ANALYSIS_STEPS.map((step) => ({ ...step, status: 'pending' }))
}

function excerpt(script, max = 150) {
  const trimmed = script.trim()
  return trimmed.length > max ? `${trimmed.slice(0, max).trimEnd()}…` : trimmed
}

/**
 * AI Scene Analysis (spec §24) — animated processing checklist.
 *
 * Flow guards are STATUS-DRIVEN, so a fresh run never inherits a
 * previous run's destination:
 *   • status 'complete' + projectId → straight to that storyboard
 *   • scenes already present        → review (analyze → review revisit)
 *   • otherwise                     → run the analysis for this session
 */
function SceneAnalysis() {
  const navigate = useNavigate()

  const [config] = useState(() => getSession()?.config || null)
  const [steps, setSteps] = useState(freshSteps)
  const [progress, setProgress] = useState(0)
  const [scenes, setScenes] = useState(null)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)

  /* ---------- session guard ---------- */
  useEffect(() => {
    const session = getSession()
    if (!session) {
      navigate('/create-project', { replace: true })
      return
    }

    // A genuinely COMPLETED run revisited here goes to its
    // storyboard. A new run (status 'analyzing') always proceeds.
    if (session.status === 'complete' && session.projectId) {
      navigate(`/storyboard/${session.projectId}`, { replace: true })
      return
    }

    // Scenes already analyzed (analyzed → review revisit)…
    if ((session.scenes?.length || session.analysisRecovery?.count) && session.status !== 'analyzing') {
      navigate('/scene-review', { replace: true })
      return
    }

  }, [navigate])

  /* ---------- run the analysis + animate the checklist ---------- */
  useEffect(() => {
    if (!config) return undefined
    const saved = getSession()
    if ((saved?.scenes?.length || saved?.analysisRecovery?.count) && saved.status !== 'analyzing') return undefined

    let cancelled = false
    const controller = new AbortController()
    const run = attempt === 0 && ['failed', 'cancelled'].includes(saved?.analysisJob?.status)
      ? Promise.reject(new Error(saved.analysisJob.error || 'Analysis stopped. Retry to recover missing scenes.'))
      : analyzeScript(config, (session) => {
      if (cancelled) return
      const value = session.analysisJob?.progress || 0
      const doneCount = Math.floor((value / 100) * ANALYSIS_STEPS.length)
      setProgress(value)
      setSteps((current) => current.map((step, index) => ({
        ...step,
        status: index < doneCount ? 'done' : index === doneCount ? 'active' : 'pending',
      })))
    }, controller.signal)
    run.then((result) => {
        if (!cancelled) {
          setSteps((current) => current.map((step) => ({ ...step, status: 'done' })))
          setProgress(100)
          setScenes(result)
        }
      }).catch((failure) => {
        if (cancelled) return
        const saved = getSession()
        if (saved?.scenes?.length || saved?.analysisRecovery?.count) { navigate('/scene-review', { replace: true }); return }
        const missing = missingAnalysisScenes(saved)
        setError(`${failure.message || 'We could not analyze your script.'}${missing.length ? ` Missing scenes: ${missing.join(', ')}.` : ''}`)
      })

    return () => {
      cancelled = true
      controller.abort()
    }
  }, [config, attempt, navigate])

  /* ---------- finish: store the result, THEN navigate ---------- */
  useEffect(() => {
    if (!scenes || error) return undefined
    const timer = setTimeout(async () => {
      await completeAnalysis(scenes) // session must be saved BEFORE navigating
      navigate('/scene-review', { replace: true })
    }, FINISH_BEAT_MS)
    return () => clearTimeout(timer)
  }, [scenes, error, navigate])

  /* ---------- actions ---------- */

  const retry = () => {
    setSteps(freshSteps())
    setProgress(0)
    setError('')
    setScenes(null)
    setAttempt((current) => current + 1)
  }

  const backToScript = async () => {
    try {
      if (config) await returnToScript(config)
      navigate('/create-project')
    } catch (failure) { setError(failure.message || 'Could not save your script. Please retry.') }
  }

  /* ---------- render ---------- */

  if (!config) {
    return <Loader message="Preparing analysis…" />
  }

  return (
    <div className="sv-analysis">
      <div className="card p-4 p-lg-5">
        <div className="text-center mb-4">
          <span className="sv-analysis-orb" aria-hidden="true">
            <i className="bi bi-stars"></i>
          </span>
          <h1 className="sv-page-title sv-heading-sm mt-3 mb-1">
            Analyzing Your <span className="sv-accent">Story</span>…
          </h1>
          <p className="sv-small sv-text-muted mb-0">{config.name}</p>
        </div>

        <div className="sv-chip-row justify-content-center mb-3">
          <span className="sv-chip">
            {STYLE_LABELS[config.style] || config.style}
          </span>
          <span className="sv-chip">{config.aspectRatio}</span>
          <span className="sv-chip">
            {config.sceneCount === 'auto'
              ? 'Auto scenes'
              : `${config.sceneCount} scenes`}
          </span>
        </div>

        <ProgressBar value={progress} label="Analysis progress" className="mb-4" />

        {error ? (
          <>
            <Alert
              variant="error"
              title="Something went wrong."
              actionLabel="Try Again"
              onAction={retry}
            >
              {error}
            </Alert>
            <div className="text-center mt-3">
              <Button variant="ghost" size="sm" icon="bi-arrow-left" onClick={backToScript}>
                Back to script
              </Button>
            </div>
          </>
        ) : (
          <>
            <ul className="sv-analysis-list" aria-label="Analysis progress">
              {steps.map((step) => (
                <li key={step.label} className={`sv-analysis-step is-${step.status}`}>
                  <span className="sv-analysis-step-icon">
                    {step.status === 'done' && (
                      <i className="bi bi-check-circle-fill" aria-hidden="true"></i>
                    )}
                    {step.status === 'active' && (
                      <span
                        className="spinner-border spinner-border-sm"
                        role="status"
                        aria-hidden="true"
                      ></span>
                    )}
                    {step.status === 'pending' && (
                      <i className={`bi ${step.icon}`} aria-hidden="true"></i>
                    )}
                  </span>
                  <span className="sv-analysis-step-label">{step.label}</span>
                </li>
              ))}
            </ul>

            <p className="sv-analysis-script sv-caption text-center mt-4 mb-0">
              &ldquo;{excerpt(config.script)}&rdquo;
            </p>

            <div className="text-center mt-4">
              <Button variant="ghost" size="sm" icon="bi-x-lg" onClick={backToScript}>
                Cancel analysis
              </Button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}

export default SceneAnalysis
