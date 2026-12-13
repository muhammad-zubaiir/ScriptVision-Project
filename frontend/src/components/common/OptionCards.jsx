import { useId } from 'react'

/**
 * Radio group rendered as selectable cards (spec §22 — visual
 * style & aspect ratio pickers). Real radio inputs keep it
 * keyboard accessible (arrows move between options); the inputs
 * are visually hidden and CSS drives the selected card via
 * `input:checked + .sv-option-card`.
 *
 * Option shape:
 *   { value, label, description?, icon?, aspect?: [w, h] }
 *
 * layout="row" → icon/frame left, text beside (visual styles)
 * layout="col" → frame on top, text centered (aspect ratios)
 */
function OptionCards({
  name,
  legend,
  hint,
  options = [],
  value,
  onChange,
  columns = 1,
  layout = 'row',
  className = '',
}) {
  const groupId = useId()
  const groupName = name || groupId

  return (
    <fieldset className={`sv-fieldset${className ? ` ${className}` : ''}`}>
      {legend && <legend className="sv-fieldset-legend">{legend}</legend>}
      {hint && <p className="sv-caption mb-2">{hint}</p>}

      <div
        className="sv-options"
        style={columns > 1 ? { gridTemplateColumns: `repeat(${columns}, 1fr)` } : undefined}
      >
        {options.map((option) => (
          <label key={option.value} className="sv-option">
            <input
              type="radio"
              className="visually-hidden"
              name={groupName}
              value={option.value}
              checked={value === option.value}
              onChange={() => onChange(option.value)}
            />
            <span
              className={`sv-option-card${layout === 'col' ? ' sv-option-card-col' : ''}`}
            >
              {option.icon && (
                <i className={`bi ${option.icon} sv-option-icon`} aria-hidden="true"></i>
              )}
              {option.aspect && (
                <span className="sv-option-framewrap" aria-hidden="true">
                  <span
                    className="sv-option-frame"
                    style={frameStyle(option.aspect)}
                  ></span>
                </span>
              )}
              <span className="sv-option-text">
                <span className="sv-option-label">{option.label}</span>
                {option.description && (
                  <span className="sv-option-desc">{option.description}</span>
                )}
              </span>
              <i className="bi bi-check-circle-fill sv-option-check" aria-hidden="true"></i>
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  )
}

/** Fit a w:h preview box proportionally inside a 44×30 box. */
function frameStyle([w, h]) {
  const scale = Math.min(44 / w, 30 / h)
  return { width: Math.round(w * scale), height: Math.round(h * scale) }
}

export default OptionCards