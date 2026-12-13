import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import PageHeader from '../components/layout/PageHeader'
import Button from '../components/common/Button'
import Loader from '../components/common/Loader'
import Alert from '../components/common/Alert'
import SceneReviewCard from '../components/storyboard/SceneReviewCard'
import SceneEditModal from '../components/storyboard/SceneEditModal'
import { useToast } from '../components/common/Toast'
import {
  STYLE_LABELS,
  getSession,
  returnToScript,
  updateScene,
  refreshSession,
  analyzeScript,
  waitForAnalysis,
} from '../services/generationService'
import { analysisRunning, missingAnalysisScenes } from '../services/analysisRecovery'

/**
 * Scene Review (spec §25) — inspect and edit the extracted scenes
 * before image generation. No session/scenes → back to Create.
 */
function SceneReview() {
  const navigate = useNavigate()
  const toast = useToast()

  const [session, setSession] = useState(() => getSession())
  const [editing, setEditing] = useState(null)
  const [saving, setSaving] = useState(false)
  const [retrying, setRetrying] = useState(false)
  const request = useRef(null)

  useEffect(() => {
    const current = getSession()
    if (!current || !current.scenes || (current.scenes.length === 0 && !current.analysisRecovery?.count)) {
      navigate('/create-project', { replace: true })
      return
    }
    const controller = new AbortController()
    request.current = controller
    refreshSession(controller.signal).then(async (updated) => {
      if (controller.signal.aborted) return
      if (updated?.id !== current.id) { navigate('/dashboard', { replace: true }); return }
      setSession(updated)
      if (analysisRunning(updated)) {
        try { setSession(await waitForAnalysis(setSession, controller.signal)) }
        catch (error) { if (!controller.signal.aborted) { setSession(getSession()); toast.error(error.message) } }
      }
    }).catch((error) => { if (!controller.signal.aborted) toast.error(error.message) })
    return () => controller.abort()
  }, [navigate, toast])

  if (!session) {
    return <Loader message="Loading your scenes…" />
  }

  const { config, scenes } = session
  const missing = missingAnalysisScenes(session)
  const busy = retrying || analysisRunning(session)

  /* ---------- actions ---------- */

  const handleBackToScript = async () => {
    try {
      await returnToScript(config)
      toast.info('Your script was restored as a draft.')
      navigate('/create-project')
    } catch (error) { toast.error(error.message || 'Could not save your script. Please retry.') }
  }

  const handleGenerateImages = () => {
    if (missing.length || busy) return
    navigate('/image-generation')
  }

  const handleRetry = async () => {
    setRetrying(true)
    try {
      await analyzeScript(config, setSession, request.current?.signal)
      setSession(getSession())
    } catch (error) {
      if (request.current?.signal.aborted) return
      setSession(getSession())
      toast.error(error.message || 'Failed scenes are saved. Retry when the service is available.')
    } finally { if (!request.current?.signal.aborted) setRetrying(false) }
  }

  const handleSaveEdit = async (changes) => {
    setSaving(true)
    try {
      const updated = await updateScene(editing.id, changes)
      setSession(updated)
      setEditing(null)
      toast.success('Scene updated.')
    } catch {
      toast.error('Something went wrong. Please try again.')
    } finally {
      setSaving(false)
    }
  }

  /* ---------- render ---------- */

  return (
    <div>
      <PageHeader
        title="Review Your"
        accent="Scenes"
        subtitle="Check the AI's breakdown before generating images — edit anything that needs adjusting."
        actions={
          <>
            <Button variant="ghost" icon="bi-arrow-left" onClick={handleBackToScript}>
              Back to Script
            </Button>
            <Button icon="bi-images" onClick={handleGenerateImages} disabled={missing.length > 0 || busy}>
              Generate Images
            </Button>
          </>
        }
      />

      {(missing.length > 0 || busy || session.status === 'analysis-partial') && (
        <Alert variant="warning" title={busy ? 'Recovering missing scenes…' : 'Analysis is incomplete'}>
          {missing.length ? `Missing scenes: ${missing.join(', ')}. ` : ''}
          Your saved scenes and edits are preserved.
          {session.analysisJob?.error && <p className="mb-2">{session.analysisJob.error}</p>}
          <div className="mt-2">
            <Button variant="secondary" size="sm" onClick={handleRetry} disabled={busy || saving} loading={retrying}>
              Retry Failed Scenes
            </Button>
          </div>
        </Alert>
      )}

      <p className="sv-caption mb-4">
        {scenes.length} scenes · {STYLE_LABELS[config.style] || config.style} ·{' '}
        {config.aspectRatio} — generated images will follow these settings.
      </p>

      <div className="row g-4">
        {scenes.map((scene) => (
          <div className="col-lg-6" key={scene.id}>
            <SceneReviewCard scene={scene} onEdit={() => { if (!busy) setEditing(scene) }} />
          </div>
        ))}
      </div>

      <SceneEditModal
        scene={editing}
        onClose={() => setEditing(null)}
        onSave={handleSaveEdit}
        saving={saving}
      />
    </div>
  )
}

export default SceneReview
