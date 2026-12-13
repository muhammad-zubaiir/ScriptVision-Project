import { useRef, useState } from 'react'
import { Link, Navigate, useParams } from 'react-router-dom'
import Button from '../components/common/Button'
import Textarea from '../components/common/Textarea'
import SceneThumbnail from '../components/storyboard/SceneThumbnail'
import SceneViewer from '../components/storyboard/SceneViewer'
import useSceneActions from '../components/storyboard/useSceneActions'
import { useToast } from '../components/common/Toast'
import { STYLE_LABELS } from '../services/generationService'
import { getViewing, saveScenePrompt } from '../services/sceneService'

const pad = (n) => String(n).padStart(2, '0')

/** Read the open board + the target scene synchronously. */
function findScene(sceneId) {
  const board = getViewing()
  if (!board) return { board: null, scene: null }
  const scene = board.scenes.find((candidate) => candidate.id === sceneId)
  return { board, scene }
}

/**
 * Scene Editor (spec §27) — /scene/:sceneId
 * Image preview + actions on the left, editable details on the
 * right (stacks image-first on mobile).
 */
function SceneEditorContent() {
  const { sceneId } = useParams()
  const toast = useToast()

  const [board, setBoard] = useState(() => findScene(sceneId).board)
  const scene = board?.scenes.find((candidate) => candidate.id === sceneId)

  const [form, setForm] = useState(() => {
    const { scene: initial } = findScene(sceneId)
    return initial
      ? {
          prompt: initial.prompt || '',
        }
      : null
  })
  const [formError, setFormError] = useState(undefined)
  const [saving, setSaving] = useState(false)
  const savingRef = useRef(false)
  const [viewerOpen, setViewerOpen] = useState(false)

  const actions = useSceneActions({
    onScenesChanged: (scenes) =>
      setBoard((current) => (current ? { ...current, scenes } : current)),
  })

  if (!board) {
    return <Navigate to="/dashboard" replace />
  }
  if (!scene) {
    return <Navigate to={`/storyboard/${board.projectId}`} replace />
  }

  const ratioCss = board.config.aspectRatio.replace(':', ' / ')
  const sceneIndex = board.scenes.indexOf(scene)
  const busy = actions.regeneratingId === scene.id

  // Portrait/square images shouldn't grow absurdly tall in the wide column
  const previewMaxWidth =
    board.config.aspectRatio === '9:16'
      ? 'min(100%, 340px)'
      : board.config.aspectRatio === '1:1'
        ? 'min(100%, 520px)'
        : '100%'

  const fileSlug =
    (board.config.name || 'storyboard')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'storyboard'
  const fileName = `${fileSlug}-scene-${pad(scene.number)}.jpg`

  const setField = (field) => (event) => {
    setForm((current) => ({ ...current, [field]: event.target.value }))
    setFormError(undefined)
  }

  const handleSave = async (regenerate = false) => {
    if (savingRef.current || busy) return
    if (!form.prompt.trim() || form.prompt.length > 2000) {
      setFormError('AI image prompt is required and must be at most 2000 characters.')
      return
    }
    savingRef.current = true
    setSaving(true)
    try {
      const next = await saveScenePrompt(scene.id, form.prompt)
      setBoard(next)
      if (regenerate) await actions.handleRegenerate(next.scenes.find((item) => item.id === scene.id))
      else toast.success('Image prompt saved.')
    } catch (error) {
      toast.error(error.message || 'Something went wrong. Please try again.')
    } finally {
      savingRef.current = false
      setSaving(false)
    }
  }

  return (
    <div>
      <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-4">
        <Link to={`/storyboard/${board.projectId}`} className="btn sv-btn-ghost">
          <i className="bi bi-arrow-left me-2" aria-hidden="true"></i>
          Back to Storyboard
        </Link>
        <span className="sv-chip">{board.config.name}</span>
      </div>

      <div className="row g-4">
        {/* ---------- Image preview (left / first on mobile) ---------- */}
        <div className="col-lg-7">
          <section className="card p-3">
            <div className="sv-editor-image" style={{ maxWidth: previewMaxWidth }}>
              <SceneThumbnail
                scene={scene}
                ratio={ratioCss}
                showCaption={false}
                busy={busy}
                busyLabel={`Regenerating Scene ${pad(scene.number)}…`}
              />
            </div>

            <p className="sv-caption text-center mt-2 mb-3" aria-live="polite">
              {busy
                ? `Regenerating Scene ${pad(scene.number)}…`
                : `Scene ${pad(scene.number)} of ${board.scenes.length}`}
            </p>

            <div className="d-flex flex-wrap justify-content-center gap-2">
              <Button
                variant="ghost"
                size="sm"
                icon="bi-download"
                loading={actions.downloadingId === scene.id}
                loadingText="Downloading…"
                onClick={() => actions.handleDownload(scene, fileName)}
                disabled={!scene.image}
              >
                Download
              </Button>
              <Button
                variant="ghost"
                size="sm"
                icon="bi-arrow-repeat"
                onClick={() => handleSave(true)}
                disabled={saving || actions.regeneratingId !== null}
              >
                Regenerate
              </Button>
              <Button
                variant="ghost"
                size="sm"
                icon="bi-arrows-fullscreen"
                onClick={() => setViewerOpen(true)}
                disabled={!scene.image}
              >
                Fullscreen
              </Button>
            </div>
          </section>
        </div>

        {/* ---------- Scene details (right / below on mobile) ---------- */}
        <div className="col-lg-5">
          <section className="card p-4">
          <h1 className="sv-section-title sv-heading-sm mb-1">
            Scene <span className="sv-accent">{pad(scene.number)}</span>
          </h1>
            <p className="sv-caption mb-4">Edit the image prompt. Regenerate saves your changes before creating a new image.</p>

            <form noValidate onSubmit={(event) => event.preventDefault()}>
              <Textarea
                label="AI Image Prompt"
                rows={10}
                maxLength={2000}
                disabled={saving || busy}
                value={form?.prompt ?? ''}
                onChange={setField('prompt')}
                error={formError}
                className="mb-3"
              />

              <div className="row g-2 mb-4">
                <div className="col-6">
                  <div className="sv-readonly-field">
                    <span className="sv-caption">Style</span>
                    <strong className="sv-small">
                      {STYLE_LABELS[board.config.style] || board.config.style}
                    </strong>
                  </div>
                </div>
                <div className="col-6">
                  <div className="sv-readonly-field">
                    <span className="sv-caption">Aspect Ratio</span>
                    <strong className="sv-small">{board.config.aspectRatio}</strong>
                  </div>
                </div>
              </div>

              <div className="d-flex flex-wrap gap-2">
                <Button onClick={() => handleSave()} disabled={busy} loading={saving} loadingText="Saving…">
                  Save Changes
                </Button>
                <Button
                  variant="secondary"
                  icon="bi-arrow-repeat"
                  onClick={() => handleSave(true)}
                  disabled={saving || actions.regeneratingId !== null}
                >
                  Regenerate Image
                </Button>
              </div>
            </form>
          </section>
        </div>
      </div>

      <SceneViewer
        open={viewerOpen}
        scenes={board.scenes}
        index={sceneIndex}
        showNavigation={false}
        showEdit={false}
        onClose={() => setViewerOpen(false)}
        onDownload={(target) => actions.handleDownload(target, fileName)}
        downloadingId={actions.downloadingId}
      />
    </div>
  )
}

export default function SceneEditor() {
  const { sceneId } = useParams()
  return <SceneEditorContent key={sceneId} />
}
