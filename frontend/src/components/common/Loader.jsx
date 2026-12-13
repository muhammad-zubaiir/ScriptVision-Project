import Spinner from './Spinner'

/** Centered page/section loading state. Never show a blank screen (spec §32). */
function Loader({ message = 'Loading…', className = '' }) {
  return (
    <div className={`sv-loader${className ? ` ${className}` : ''}`} role="status" aria-live="polite">
      <Spinner />
      {message && <p className="sv-small sv-text-muted mb-0">{message}</p>}
    </div>
  )
}

export default Loader
