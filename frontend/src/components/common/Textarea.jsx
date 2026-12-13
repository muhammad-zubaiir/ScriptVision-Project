import { useId } from 'react'

/**
 * Multi-line field (the script editor builds on this).
 * `showCount` displays the character count for controlled inputs.
 */
function Textarea({
  label,
  hint,
  error,
  rows = 5,
  showCount = false,
  id,
  className,
  ...rest
}) {
  const autoId = useId()
  const fieldId = id || autoId
  const hintId = hint ? `${fieldId}-hint` : undefined
  const errorId = error ? `${fieldId}-error` : undefined
  const describedBy = [hintId, errorId].filter(Boolean).join(' ') || undefined
  const value = typeof rest.value === 'string' ? rest.value : ''

  return (
    <div className={className}>
      {label && (
        <label htmlFor={fieldId} className="form-label sv-small fw-semibold">
          {label}
        </label>
      )}
      <textarea
        id={fieldId}
        rows={rows}
        className={`form-control${error ? ' is-invalid' : ''}`}
        aria-invalid={error ? 'true' : undefined}
        aria-describedby={describedBy}
        {...rest}
      />

      {showCount && !error && (
        <div className="sv-caption text-end mt-1">{value.length} characters</div>
      )}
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

export default Textarea