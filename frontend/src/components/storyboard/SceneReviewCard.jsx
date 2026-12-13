import Button from '../common/Button'

const pad = (n) => String(n).padStart(2, '0')

/**
 * Scene Review exposes only the number and editable description.
 */
function SceneReviewCard({ scene, onEdit }) {
  return (
    <article className="card sv-scene-card h-100">
      <div className="sv-scene-card-head">
        <span className="sv-scene-number">Scene {pad(scene.number)}</span>
        <Button variant="ghost" size="sm" icon="bi-pencil" onClick={onEdit}>
          Edit
        </Button>
      </div>

      <p className="sv-scene-desc mb-3">{scene.description}</p>

    </article>
  )
}

export default SceneReviewCard
