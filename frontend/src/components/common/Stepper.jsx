import { useId } from 'react'
import { MAX_SCENES } from '../../services/generationLimits'
import { createSceneCountInput } from '../../services/sceneCountInput'

/**
 * Numeric stepper (spec §22: "− 8 +"). Buttons step by one and
 * clamp to [min, max]; the middle is a real number input.
 * `disabled` grays the whole control out (used by Auto Scene).
 */
function Stepper({
  label,
  value,
  onChange,
  min = 1,
  max = MAX_SCENES,
  hint,
  id,
  className = '',
  disabled = false,
}) {
  const autoId = useId()
  const fieldId = id || autoId
  const hintId = hint ? `${fieldId}-hint` : undefined

  const { handleInput, handleBlur, step } = createSceneCountInput({ value, onChange, min, max, disabled })

  return (
    <div className={className}>
      {label && (
        <label htmlFor={fieldId} className="form-label sv-small fw-semibold">
          {label}
        </label>
      )}

      <div className={`sv-stepper${disabled ? ' sv-stepper-disabled' : ''}`}>
        <button
          type="button"
          onClick={() => step(-1)}
          disabled={disabled || value <= min}
          aria-label="Decrease scene count"
        >
          <i className="bi bi-dash-lg" aria-hidden="true"></i>
        </button>
        <input
          id={fieldId}
          type="number"
          inputMode="numeric"
          className="sv-stepper-input"
          value={value}
          placeholder={disabled ? 'Auto' : undefined}
          min={min}
          max={max}
          disabled={disabled}
          onChange={handleInput}
          onBlur={handleBlur}
          aria-describedby={hintId}
        />
        <button
          type="button"
          onClick={() => step(1)}
          disabled={disabled || value >= max}
          aria-label="Increase scene count"
        >
          <i className="bi bi-plus-lg" aria-hidden="true"></i>
        </button>
      </div>

      {hint && (
        <div id={hintId} className="form-text sv-caption">
          {hint}
        </div>
      )}
    </div>
  )
}

export default Stepper
