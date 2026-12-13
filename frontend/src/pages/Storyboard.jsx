import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import Alert from '../components/common/Alert'
import Button from '../components/common/Button'
import Loader from '../components/common/Loader'
import ConfirmModal from '../components/common/ConfirmModal'
import { useToast } from '../components/common/Toast'
import SceneCard from '../components/storyboard/SceneCard'
import SceneViewer from '../components/storyboard/SceneViewer'
import useSceneActions from '../components/storyboard/useSceneActions'
import { clearSession } from '../services/generationService'
import { deleteProject } from '../services/projectService'
import { downloadImagesAsZip } from '../services/downloadService'
import {
  addScene,
  clearViewing,
  deleteScene,
  getStoryboard,
  saveStoryboard,
} from '../services/sceneService'

const pad = (n) => String(n).padStart(2, '0')
const EMPTY_SCENES = []

/**
 * Storyboard (spec §26) — the main result screen.
 * /storyboard/:projectId
 */
function StoryboardContent() {
  const { projectId } = useParams()
  const navigate = useNavigate()
  const toast = useToast()

  const [board, setBoard] = useState(null)
  const [error, setError] = useState(false)

  const [viewerIndex, setViewerIndex] = useState(null)
  const [sceneDeleteTarget, setSceneDeleteTarget] = useState(null)
  const [deletingScene, setDeletingScene] = useState(false)
  const [projectDeleteOpen, setProjectDeleteOpen] = useState(false)
  const [deletingProject, setDeletingProject] = useState(false)

  const [saving, setSaving] = useState(false)
  const [downloadingAll, setDownloadingAll] = useState(false)
  const [addingScene, setAddingScene] = useState(false)

  useEffect(() => {
    let cancelled = false
    getStoryboard(projectId)
      .then((result) => {
        if (!cancelled && result.resumable) { navigate(`/projects/${projectId}/resume`, { replace: true }); return }
        if (!cancelled) setBoard(result)
      })
      .catch(() => {
        if (!cancelled) setError(true)
      })
    return () => {
      cancelled = true
    }
  }, [projectId, navigate])

  const actions = useSceneActions({
    onScenesChanged: (scenes) =>
      setBoard((current) => (current ? { ...current, scenes } : current)),
  })

  const scenes = board?.scenes ?? EMPTY_SCENES
  const doneScenes = useMemo(
    () => scenes.filter((scene) => scene.imageStatus === 'done'),
    [scenes],
  )
  const ratioCss = board ? board.config.aspectRatio.replace(':', ' / ') : '16 / 9'

  const fileSlug =
    (board?.config.name || 'storyboard')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'storyboard'
  const fileNameFor = (scene) => `${fileSlug}-scene-${pad(scene.number)}.jpg`

  /* ---------- header actions ---------- */

  const handleSave = async () => {
    if (saving) return
    setSaving(true)
    try {
      await saveStoryboard()
      toast.success('Storyboard saved.')
    } catch {
      toast.error('Something went wrong. Please try again.')
    } finally {
      setSaving(false)
    }
  }

  const handleDownloadAll = async () => {
    if (downloadingAll || doneScenes.length === 0) return
    setDownloadingAll(true)
    try {
      const added = await downloadImagesAsZip(
        doneScenes.map((scene) => ({
          url: scene.image,
          filename: fileNameFor(scene),
        })),
        `${fileSlug}-storyboard.zip`,
      )
      if (added === doneScenes.length) {
        toast.success('Storyboard downloaded as a ZIP.')
      } else {
        toast.warning(`ZIP downloaded with ${added} of ${doneScenes.length} images.`)
      }
    } catch {
      toast.error('Something went wrong. Please try again.')
    } finally {
      setDownloadingAll(false)
    }
  }

  /* ---------- scene actions ---------- */

  const handleAddScene = async () => {
    if (addingScene || actions.regeneratingId) return
    setAddingScene(true)
    try {
      const { board: next, scene } = await addScene()
      setBoard(next)
      toast.success('Scene added.')
      navigate(`/scene/${scene.id}`)
    } catch {
      toast.error('Something went wrong. Please try again.')
    } finally {
      setAddingScene(false)
    }
  }

  const confirmSceneDelete = async () => {
    setDeletingScene(true)
    try {
      const next = await deleteScene(sceneDeleteTarget.id)
      setBoard(next)
      setSceneDeleteTarget(null)
      toast.success('Scene deleted.')
    } catch {
      toast.error('Something went wrong. Please try again.')
    } finally {
      setDeletingScene(false)
    }
  }

  const confirmProjectDelete = async () => {
    setDeletingProject(true)
    try {
      await deleteProject(projectId)
      if (board?.source === 'session') await clearSession()
      clearViewing()
      toast.success('Project deleted.')
      navigate('/dashboard')
    } catch {
      toast.error('Something went wrong. Please try again.')
    } finally {
      setDeletingProject(false)
    }
  }

  /* ---------- render ---------- */

  if (error) {
    return (
      <Alert
        variant="error"
        title="Project couldn't be loaded."
        actionLabel="Back to Projects"
        onAction={() => navigate('/dashboard')}
      >
        We couldn&apos;t load this storyboard.
      </Alert>
    )
  }

  if (!board) {
    return <Loader message="Loading storyboard…" />
  }

  return (
    <div>
      {/* ---------- Header (spec §26) ---------- */}
      <div className="d-flex flex-wrap align-items-center justify-content-between gap-3 mb-4">
        <div className="d-flex align-items-center gap-2">
          <Link to="/dashboard" className="sv-icon-btn" aria-label="Back to projects">
            <i className="bi bi-arrow-left" aria-hidden="true"></i>
          </Link>
          <div>
            <h1 className="sv-page-title mb-1">{board.config.name}</h1>
            <div className="sv-chip-row">
              <span className="sv-chip">{scenes.length} scenes</span>
              <span className="sv-chip">{board.config.aspectRatio}</span>
            </div>
          </div>
        </div>

        <div className="d-flex flex-wrap align-items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            icon="bi-save"
            loading={saving}
            loadingText="Saving…"
            onClick={handleSave}
          >
            Save
          </Button>
          <Button
            size="sm"
            icon="bi-download"
            loading={downloadingAll}
            loadingText="Zipping…"
            onClick={handleDownloadAll}
            disabled={doneScenes.length === 0}
          >
            Download All
          </Button>

          <div className="dropdown">
            <button
              type="button"
              className="sv-icon-btn"
              data-bs-toggle="dropdown"
              aria-expanded="false"
              aria-label="More actions"
            >
              <i className="bi bi-three-dots" aria-hidden="true"></i>
            </button>
            <ul className="dropdown-menu dropdown-menu-end">
              {board.source === 'session' && (
                <>
                  <li>
                    <button
                      type="button"
                      className="dropdown-item"
                      onClick={() => navigate('/scene-review')}
                    >
                      <i className="bi bi-list-check me-2" aria-hidden="true"></i>
                      Back to Scene Review
                    </button>
                  </li>
                  <li>
                    <hr className="dropdown-divider" />
                  </li>
                </>
              )}
              <li>
                <button
                  type="button"
                  className="dropdown-item sv-dropdown-danger"
                  onClick={() => setProjectDeleteOpen(true)}
                >
                  <i className="bi bi-trash me-2" aria-hidden="true"></i>
                  Delete Project
                </button>
              </li>
            </ul>
          </div>
        </div>
      </div>

      {/* ---------- Grid ---------- */}
      {scenes.length === 0 ? (
        <div className="sv-empty">
          <div className="sv-empty-icon">
            <i className="bi bi-images" aria-hidden="true"></i>
          </div>
          <h2 className="sv-section-title mb-2">No scenes yet</h2>
          <p className="sv-small sv-text-muted mb-0">
            Add a scene to start building this storyboard.
          </p>
          <Button
            className="mt-4"
            icon="bi-plus-lg"
            onClick={handleAddScene}
            loading={addingScene}
            loadingText="Adding…"
          >
            Add Scene
          </Button>
        </div>
      ) : (
        <div className="row g-4">
          {scenes.map((scene) => (
            <div className="col-12 col-sm-6 col-lg-4 col-xl-3" key={scene.id}>
              <SceneCard
                scene={scene}
                ratio={ratioCss}
                busy={actions.regeneratingId === scene.id}
                downloading={actions.downloadingId === scene.id}
                regenerateDisabled={actions.regeneratingId !== null}
                onView={() => setViewerIndex(scenes.indexOf(scene))}
                onEdit={() => navigate(`/scene/${scene.id}`)}
                onRegenerate={() => actions.handleRegenerate(scene)}
                onDownload={() => actions.handleDownload(scene, fileNameFor(scene))}
                onDelete={() => setSceneDeleteTarget(scene)}
              />
            </div>
          ))}

          <div className="col-12 col-sm-6 col-lg-4 col-xl-3">
            <button
              type="button"
              className="sv-add-scene"
              onClick={handleAddScene}
              disabled={addingScene || actions.regeneratingId !== null}
            >
              {addingScene ? (
                <span
                  className="spinner-border spinner-border-sm"
                  role="status"
                  aria-hidden="true"
                ></span>
              ) : (
                <i className="bi bi-plus-lg" aria-hidden="true"></i>
              )}
              <span>{addingScene ? 'Adding…' : 'Add Scene'}</span>
            </button>
          </div>
        </div>
      )}

      {/* ---------- Lightbox ---------- */}
      <SceneViewer
        open={viewerIndex !== null}
        scenes={scenes}
        index={viewerIndex ?? 0}
        onClose={() => setViewerIndex(null)}
        onNavigate={setViewerIndex}
        onDownload={(scene) => actions.handleDownload(scene, fileNameFor(scene))}
        onEdit={(scene) => navigate(`/scene/${scene.id}`)}
        downloadingId={actions.downloadingId}
      />

      {/* ---------- Delete scene (spec §31) ---------- */}
      <ConfirmModal
        open={sceneDeleteTarget !== null}
        onClose={() => {
          if (!deletingScene) setSceneDeleteTarget(null)
        }}
        onConfirm={confirmSceneDelete}
        loading={deletingScene}
        title="Delete this scene?"
        message="The scene and generated image will be removed."
      />

      {/* ---------- Delete project ---------- */}
      <ConfirmModal
        open={projectDeleteOpen}
        onClose={() => {
          if (!deletingProject) setProjectDeleteOpen(false)
        }}
        onConfirm={confirmProjectDelete}
        loading={deletingProject}
        title="Delete this project?"
        message="This action cannot be undone."
      />
    </div>
  )
}

export default function Storyboard() {
  const { projectId } = useParams()
  return <StoryboardContent key={projectId} />
}
