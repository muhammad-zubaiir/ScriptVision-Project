import { Link } from 'react-router-dom'
import logo from '../../assets/scriptvision-logo.png'

/**
 * ScriptVision brand lockup — logo image + two-tone wordmark:
 * "Script" in white, "Vision" in the brand blue.
 */
function Brand({ to = '/dashboard' }) {
  return (
    <Link to={to} className="sv-brand" aria-label="ScriptVision home">
      <img src={logo} alt="" className="sv-brand-logo" />
      <span className="sv-brand-name">
        <span className="sv-brand-script">Script</span>
        <span className="sv-brand-vision">Vision</span>
      </span>
    </Link>
  )
}

export default Brand