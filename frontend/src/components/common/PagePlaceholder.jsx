import { Link } from 'react-router-dom'

/**
 * TEMPORARY page scaffold used while the shell is being built.
 * Each page swaps this for its real UI in a later step; this
 * component gets deleted once every page is real.
 */
function PagePlaceholder({ icon = 'bi-file-earmark', title, description, step, meta, action }) {
  return (
    <div className="sv-placeholder text-center">
      <div className="sv-placeholder-icon mb-3">
        <i className={`bi ${icon}`} aria-hidden="true"></i>
      </div>
      <h1 className="sv-page-title mb-2">{title}</h1>
      <p className="sv-text-muted mb-3 mx-auto" style={{ maxWidth: '36rem' }}>
        {description}
      </p>

      <div className="d-flex flex-wrap justify-content-center align-items-center gap-2">
        {step ? <span className="sv-chip">Planned · Step {step}</span> : null}
        {meta ? (
          <span className="sv-chip">
            Route param · <strong>{meta}</strong>
          </span>
        ) : null}
      </div>

      {action ? (
        <Link to={action.to} className="btn btn-primary mt-4">
          {action.label}
        </Link>
      ) : null}
    </div>
  )
}

export default PagePlaceholder