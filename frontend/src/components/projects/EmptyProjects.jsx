import { Link } from 'react-router-dom'

/**
 * Dashboard empty states (spec §34):
 *  - no projects at all          → "No projects yet"
 *  - search returned nothing     → "No projects found" + clear search
 * Rendering the second variant is triggered by passing `query`.
 */
function EmptyProjects({ query, onClearSearch }) {
  if (query) {
    return (
      <div className="sv-empty">
        <div className="sv-empty-icon">
          <i className="bi bi-search" aria-hidden="true"></i>
        </div>
        <h2 className="sv-section-title mb-2">No projects found</h2>
        <p className="sv-small sv-text-muted mb-0">
          No projects match &ldquo;<strong>{query}</strong>&rdquo;. Try a different name.
        </p>
        <button
          type="button"
          className="btn btn-outline-secondary mt-4"
          onClick={onClearSearch}
        >
          Clear search
        </button>
      </div>
    )
  }

  return (
    <div className="sv-empty">
      <div className="sv-empty-icon">
        <i className="bi bi-film" aria-hidden="true"></i>
      </div>
      <h2 className="sv-section-title mb-2">No projects yet</h2>
      <p className="sv-small sv-text-muted mb-0">
        Create your first visual storyboard from a script.
      </p>
      <Link to="/create-project" className="btn btn-primary mt-4">
        <i className="bi bi-plus-lg me-2" aria-hidden="true"></i>
        Create New Project
      </Link>
    </div>
  )
}

export default EmptyProjects