/** Bootstrap spinner with a screen-reader label. */
function Spinner({ size = 'md', label = 'Loading…', className = '' }) {
  const sizeClass = size === 'sm' ? ' spinner-border-sm' : ''
  return (
    <span
      className={`spinner-border${sizeClass}${className ? ` ${className}` : ''}`}
      role="status"
    >
      <span className="visually-hidden">{label}</span>
    </span>
  )
}

export default Spinner