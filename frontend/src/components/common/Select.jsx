import { useId } from 'react'

/**
 * Dropdown select. `options` accepts either strings or
 * { value, label } objects.
 */
function Select({ label, hint, error, options = [], placeholder, id, className, ...rest }) {
  const autoId = useId()
  const fieldId = id || autoId
  const normalized = options.map((option) =>
    typeof option === 'string' ? { value: option, label: option } : option,
  )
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
      <select
        id={fieldId}
        className={`form-select${error ? ' is-invalid' : ''}`}
        aria-invalid={error ? 'true' : undefined}
        aria-describedby={describedBy}
        {...rest}
      >
        {placeholder !== undefined && <option value="">{placeholder}</option>}
        {normalized.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>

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

export default Select