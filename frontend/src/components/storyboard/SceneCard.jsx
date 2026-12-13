import Button from '../common/Button'
import SceneThumbnail from './SceneThumbnail'

const pad = (n) => String(n).padStart(2, '0')

/**
 * Storyboard scene card (spec §26): image (click = View),
 * scene number, description, and the five scene actions.
 * State is communicated with icons + text, never color alone.
 */
function SceneCard({
  scene,
  ratio,
  busy = false,
  downloading = false,
  regenerateDisabled = false,
  onView,
  onEdit,
  onRegenerate,
  onDownload,
  onDelete,
}) {
  return (
    <article className="sv-story-card">
      <button
        type="button"
        className="sv-story-thumb"
        onClick={onView}
        disabled={!scene.image}
        aria-label={`View scene ${pad(scene.number)}`}
      >
        <SceneThumbnail
          scene={scene}
          ratio={ratio}
          showCaption={false}
          busy={busy}
          busyLabel={`Regenerating Scene ${pad(scene.number)}…`}
        />
      </button>

      <div className="sv-story-body">
        <div className="d-flex align-items-center justify-content-between gap-2 mb-1">
          <span className="sv-scene-number">Scene {pad(scene.number)}</span>
          {scene.imageStatus === 'error' && (
            <span className="sv-story-flag is-error">
              <i className="bi bi-exclamation-triangle-fill" aria-hidden="true"></i>
              Failed
            </span>
          )}
          {busy && (
            <span className="sv-story-flag is-busy" aria-live="polite">
              <span
                className="spinner-border spinner-border-sm"
                role="status"
                aria-hidden="true"
              ></span>
              Regenerating
            </span>
          )}
        </div>

        <p className="sv-story-desc">{scene.description}</p>

        <div className="sv-story-actions">
          <Button variant="ghost" size="sm" icon="bi-eye" onClick={onView} disabled={!scene.image}>
            View
          </Button>
          <Button variant="ghost" size="sm" icon="bi-pencil" onClick={onEdit}>
            Edit
          </Button>
          <Button
            variant="ghost"
            size="sm"
            icon="bi-arrow-repeat"
            onClick={onRegenerate}
            disabled={regenerateDisabled}
            loading={busy}
          >
            Regenerate
          </Button>
          <Button
            variant="ghost"
            size="sm"
            icon="bi-download"
            onClick={onDownload}
            loading={downloading}
            loadingText="Downloading…"
            disabled={!scene.image}          >
            Download
          </Button>
          <Button
            variant="ghost"
            size="sm"
            icon="bi-trash"
            onClick={onDelete}
            className="sv-text-danger"
          >
            Delete
          </Button>
        </div>
      </div>
    </article>
  )
}

export default SceneCard