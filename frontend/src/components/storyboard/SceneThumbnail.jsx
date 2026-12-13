import Spinner from '../common/Spinner'

const pad = (n) => String(n).padStart(2, '0')

/**
 * A stateful storyboard image tile (spec §16 — Default /
 * Generating / Success / Error + Regenerating overlay), reused
 * by Image Generation, the Storyboard, and the Scene Editor.
 *
 *   done       → the generated image (fades in)
 *   generating → skeleton shimmer + spinner
 *   pending    → quiet placeholder; shimmer when a confirmed job is waiting
 *   error      → skeleton + danger icon
 *   busy       → translucent overlay + spinner + label ON TOP of
 *                the existing image (spec §28: the previous image
 *                stays visible while regenerating)
 */
function SceneThumbnail({
  scene,
  ratio = '16 / 9',
  showCaption = true,
  busy = false,
  busyLabel = 'Generating…',
  className = '',
  animateWaiting = false,
}) {
  const classes = [
    'sv-thumb',
    `sv-thumb-${scene.imageStatus}`,
    busy ? 'sv-thumb-busy' : '',
    scene.image ? 'sv-thumb-has-image' : '',
    animateWaiting ? 'sv-thumb-waiting' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <figure className={classes}>
      <div className="sv-thumb-frame" style={{ aspectRatio: ratio }} aria-busy={scene.imageStatus === 'generating' || busy || undefined}>
        {scene.image && (
          <img
            src={scene.image}
            alt={`Scene ${pad(scene.number)} generated frame`}
            loading="lazy"
          />
        )}

        {scene.imageStatus === 'generating' && (
          <div className="sv-thumb-state" role="status" aria-live="polite">
            <Spinner size="sm" label={`Generating scene ${scene.number}`} />
            <span>Generating image...</span>
          </div>
        )}

        {!scene.image && scene.imageStatus === 'pending' && (
          <div className="sv-thumb-state sv-thumb-placeholder">
            <i className="bi bi-image" aria-hidden="true" />
            <span>{animateWaiting ? 'Waiting for generation' : 'Image not generated'}</span>
          </div>
        )}

        {scene.imageStatus === 'error' && (
          <div className="sv-thumb-state">
            <i className="bi bi-exclamation-triangle-fill" aria-hidden="true"></i>
          </div>
        )}

        {busy && scene.imageStatus !== 'generating' && (
          <div className="sv-thumb-overlay">
            <Spinner size="sm" label={busyLabel} />
            <span className="sv-thumb-overlay-label">{busyLabel}</span>
          </div>
        )}
      </div>

      {showCaption && (
        <figcaption className="sv-thumb-caption">Scene {pad(scene.number)}</figcaption>
      )}
    </figure>
  )
}

export default SceneThumbnail
