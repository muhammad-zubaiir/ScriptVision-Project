import { useEffect } from 'react'
import Modal from '../common/Modal'
import Button from '../common/Button'

const pad = (n) => String(n).padStart(2, '0')

/**
 * Fullscreen lightbox for a scene image: prev/next navigation
 * (buttons + arrow keys), Download and Edit actions.
 */
function SceneViewer({
  open,
  scenes = [],
  index = 0,
  onClose,
  onNavigate,
  onDownload,
  onEdit,
  downloadingId,
  showNavigation = true,
  showEdit = true,
}) {
  const safeIndex = scenes.length > 0 ? Math.min(Math.max(index, 0), scenes.length - 1) : 0
  const scene = scenes[safeIndex]

  // Arrow-key navigation while open
  useEffect(() => {
    if (!open || !showNavigation || scenes.length < 2) return undefined
    const handleKey = (event) => {
      if (event.key === 'ArrowLeft') {
        onNavigate((safeIndex - 1 + scenes.length) % scenes.length)
      }
      if (event.key === 'ArrowRight') {
        onNavigate((safeIndex + 1) % scenes.length)
      }
    }
    document.addEventListener('keydown', handleKey)
    return () => document.removeEventListener('keydown', handleKey)
  }, [open, showNavigation, safeIndex, scenes.length, onNavigate])

  if (!open || !scene) return null

  const goPrevious = () => onNavigate((safeIndex - 1 + scenes.length) % scenes.length)
  const goNext = () => onNavigate((safeIndex + 1) % scenes.length)

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={`Scene ${pad(scene.number)}`}
      footer={
        <>
          <Button
            variant="ghost"
            size="sm"
            icon="bi-download"
            loading={downloadingId === scene.id}
            loadingText="Downloading…"
            onClick={() => onDownload?.(scene)}
            disabled={!scene.image}
          >
            Download
          </Button>
          {showEdit && (
            <Button variant="ghost" size="sm" icon="bi-pencil" onClick={() => onEdit?.(scene)}>
              Edit
            </Button>
          )}
          {showNavigation && (
            <div className="ms-auto d-flex gap-2">
              <Button
                variant="secondary"
                size="sm"
                onClick={goPrevious}
                aria-label="Previous scene"
                disabled={scenes.length < 2}
              >
                <i className="bi bi-chevron-left" aria-hidden="true"></i>
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={goNext}
                aria-label="Next scene"
                disabled={scenes.length < 2}
              >
                <i className="bi bi-chevron-right" aria-hidden="true"></i>
              </Button>
            </div>
          )}
        </>
      }
    >
      <div className="sv-viewer-image">
        {scene.image ? (
          <img src={scene.image} alt={`Scene ${pad(scene.number)} frame`} />
        ) : (
          <div className="sv-thumb-state">
            <i className="bi bi-exclamation-triangle-fill" aria-hidden="true"></i>
          </div>
        )}
      </div>
      <p className="sv-caption text-center mt-2 mb-0">
        {showNavigation ? `${safeIndex + 1} of ${scenes.length} — ` : ''}
        {scene.description}
      </p>
    </Modal>
  )
}

export default SceneViewer
