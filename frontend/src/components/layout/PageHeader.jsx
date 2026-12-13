/**
 * Standard workspace page header — reference heading style:
 * optional kicker, UPPERCASE title with an optional accent word
 * in the brand gradient, subtitle, and an actions slot.
 */
function PageHeader({ kicker, title, accent, subtitle, actions }) {
  return (
    <div className="sv-page-header d-flex flex-wrap align-items-end justify-content-between gap-3 mb-4">
      <div>
        {kicker && <p className="sv-kicker">{kicker}</p>}
        <h1 className="sv-page-title sv-heading-sm mb-1">
          {title}
          {accent ? (
            <>
              {' '}
              <span className="sv-accent">{accent}</span>
            </>
          ) : null}
        </h1>
        {subtitle && <p className="sv-small sv-text-muted mb-0">{subtitle}</p>}
      </div>
      {actions && <div className="d-flex flex-wrap gap-2">{actions}</div>}
    </div>
  )
}

export default PageHeader