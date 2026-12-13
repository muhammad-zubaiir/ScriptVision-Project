import Spinner from '../common/Spinner'

const pad = (n) => String(n).padStart(2, '0')

const STATUS = {
  done: { icon: 'bi-check-circle-fill', label: 'Complete' },
  generating: { icon: null, label: 'Generating…' },
  pending: { icon: 'bi-clock', label: 'Waiting' },
  error: { icon: 'bi-exclamation-circle-fill', label: 'Failed' },
}

/**
 * The per-scene status list (spec §26):
 *   Scene 01   ✓ Complete
 *   Scene 03   Generating…
 *   Scene 04   Waiting
 */
function GenerationProgress({ scenes = [] }) {
  return (
    <ol className="sv-gen-list" aria-label="Image generation progress">
      {scenes.map((scene) => {
        const status = STATUS[scene.imageStatus] || STATUS.pending
        return (
          <li key={scene.id} className={`sv-gen-row is-${scene.imageStatus}`}>
            <span className="sv-gen-number">Scene {pad(scene.number)}</span>
            <span className="sv-gen-status">
              {scene.imageStatus === 'generating' ? (
                <Spinner size="sm" label={`Generating scene ${scene.number}`} />
              ) : (
                <i className={`bi ${status.icon}`} aria-hidden="true"></i>
              )}
              {status.label}
            </span>
          </li>
        )
      })}
    </ol>
  )
}

export default GenerationProgress