import { useId } from 'react'

/**
 * Form input with label, optional leading icon, hint and error.
 * Error state = red border + message below (never color-only —
 * there is always an icon + text, spec §45).
 */
function Input({ label, hint, error, icon, id, className, ...rest }) {
  const autoId = useId()
  const fieldId = id || autoId
  const hintId = hint ? `${fieldId}-hint` : undefined
  const errorId = error ? `${fieldId}-error` : undefined
  const describedBy = [hintId, errorId].filter(Boolean).join(' ') || undefined

  return (
    <div className={className}>
      {label && (
        <label htmlFor={fieldId} className="form-label sv-small fw-semibold">
          {label}
        </label>
      )}

      <div className={icon ? 'sv-input-icon' : undefined}>
        {icon && <i className={`bi ${icon} sv-input-icon-glyph`} aria-hidden="true"></i>}
        <input
          id={fieldId}
          className={`form-control${error ? ' is-invalid' : ''}`}
          aria-invalid={error ? 'true' : undefined}
          aria-describedby={describedBy}
          {...rest}
        />
      </div>

      {hint && !error && (
        <div id={hintId} className="form-text sv-caption">
          {hint}
        </div>
      )}
      {error && (
        <div id={errorId} className="sv-field-error">
          <i className="bi bi-exclamation-circle" aria-hidden="true"></i>
          <span>{error}</span>
        </div>
      )}
    </div>
  )
}

export default Input