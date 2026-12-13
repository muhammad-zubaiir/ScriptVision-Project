import { useId, useState } from 'react'

/**
 * Password field with an eye toggle (show/hide) and an optional
 * leading icon (e.g. bi-lock). Same label/hint/error conventions
 * as Input.
 */
function PasswordInput({ label, hint, error, icon, id, className, ...rest }) {
  const autoId = useId()
  const fieldId = id || autoId
  const [visible, setVisible] = useState(false)

  return (
    <div className={className}>
      {label && (
        <label htmlFor={fieldId} className="form-label sv-small fw-semibold">
          {label}
        </label>
      )}

      <div className="sv-password">
        {icon && (
          <i className={`bi ${icon} sv-password-glyph`} aria-hidden="true"></i>
        )}
        <input
          id={fieldId}
          type={visible ? 'text' : 'password'}
          className={`form-control${icon ? ' has-leading-icon' : ''}${error ? ' is-invalid' : ''}`}
          aria-invalid={error ? 'true' : undefined}
          {...rest}
        />
        <button
          type="button"
          className="sv-password-toggle"
          onClick={() => setVisible((current) => !current)}
          aria-label={visible ? 'Hide password' : 'Show password'}
          aria-pressed={visible}
        >
          <i className={`bi ${visible ? 'bi-eye-slash' : 'bi-eye'}`} aria-hidden="true"></i>
        </button>
      </div>

      {hint && !error && <div className="form-text sv-caption">{hint}</div>}
      {error && (
        <div className="sv-field-error">
          <i className="bi bi-exclamation-circle" aria-hidden="true"></i>
          <span>{error}</span>
        </div>
      )}
    </div>
  )
}

export default PasswordInput