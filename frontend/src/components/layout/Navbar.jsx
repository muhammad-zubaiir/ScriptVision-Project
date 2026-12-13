import { Link } from 'react-router-dom'
import Brand from './Brand'

/** Mobile top bar — hamburger opens the offcanvas drawer. Hidden on desktop. */
function Navbar() {
  return (
    <header className="sv-mobile-navbar d-lg-none">
      <button
        type="button"
        className="sv-icon-btn"
        data-bs-toggle="offcanvas"
        data-bs-target="#sv-mobile-sidebar"
        aria-controls="sv-mobile-sidebar"
        aria-label="Open navigation menu"
      >
        <i className="bi bi-list" aria-hidden="true"></i>
      </button>

      <Brand />

      <Link to="/create-project" className="sv-icon-btn" aria-label="Create a new project">
        <i className="bi bi-plus-lg" aria-hidden="true"></i>
      </Link>
    </header>
  )
}

export default Navbar