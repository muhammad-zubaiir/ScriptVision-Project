/**
 * Slim progress bar themed with ScriptVision tokens.
 * `value` is clamped to 0–100.
 */
function ProgressBar({ value = 0, label = 'Progress', className = '' }) {
  const clamped = Math.min(100, Math.max(0, Math.round(value)))

  return (
    <div
      className={`progress sv-progress${className ? ` ${className}` : ''}`}
      role="progressbar"
      aria-label={label}
      aria-valuenow={clamped}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <div className="progress-bar" style={{ width: `${clamped}%` }} />
    </div>
  )
}

export default ProgressBar