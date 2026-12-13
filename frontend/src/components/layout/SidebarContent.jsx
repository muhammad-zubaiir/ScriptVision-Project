import { InfoLink } from '../common/InfoModals'
import { useEffect, useState } from 'react'
import { Link, NavLink } from 'react-router-dom'
import Brand from './Brand'
import { getCurrentUser } from '../../services/authService'

const NAV_ITEMS = [
  { to: '/dashboard', icon: 'bi-grid-1x2', label: 'Projects' },
]

const BOTTOM_ITEMS = [
  { to: '/settings', icon: 'bi-gear', label: 'Settings' },
]

/**
 * Everything the sidebar shows. Shared by the desktop Sidebar
 * and the mobile MobileSidebar so the two never drift apart.
 *
 * TOP: brand, New Project, Projects.
 * BOTTOM (pinned): Help, Settings, then the user profile.
 * The user block re-reads itself whenever authService announces
 * a change (sign-in, profile update) — no page refresh needed.
 */
function SidebarContent({ mobile = false }) {
  const [user, setUser] = useState(() => getCurrentUser())

  useEffect(() => {
    const refresh = () => setUser(getCurrentUser())
    window.addEventListener('scriptvision:user-changed', refresh)
    return () => window.removeEventListener('scriptvision:user-changed', refresh)
  }, [])

  return (
    <>
      {/* Brand (+ close button on mobile) */}
      <div className="d-flex align-items-center justify-content-between mb-4">
        <Brand />
        {mobile && (
          <button
            type="button"
            className="btn-close"
            data-bs-dismiss="offcanvas"
            aria-label="Close menu"
          ></button>
        )}
      </div>

      {/* Primary action */}
      <Link to="/create-project" className="btn btn-primary w-100 mb-4">
        <i className="bi bi-plus-lg me-2" aria-hidden="true"></i>
        New Project
      </Link>

      {/* Navigation — workspace items only */}
      <nav aria-label="Main navigation">
        <ul className="list-unstyled d-flex flex-column gap-1 mb-0">
          {NAV_ITEMS.map((item) => (
            <li key={item.to}>
              <NavLink to={item.to} className="sv-side-link">
                <i className={`bi ${item.icon}`} aria-hidden="true"></i>
                {item.label}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>

      {/* Bottom cluster: Help + Settings + user profile, pinned
          to the sidebar bottom via margin-top: auto */}
      <div className="sv-user mt-auto">
        <ul className="list-unstyled d-flex flex-column gap-1 mb-3">
          {BOTTOM_ITEMS.map((item) => (
            <li key={item.to}>
              <NavLink to={item.to} className="sv-side-link">
                <i className={`bi ${item.icon}`} aria-hidden="true"></i>
                {item.label}
              </NavLink>
            </li>
          ))}

        {/* Help opens the Help Center modal */}
                    {/* Help opens the Help Center modal */}
          <li>
            <InfoLink type="help" linkClassName="sv-side-link">
              <i className="bi bi-question-circle" aria-hidden="true"></i>
              Help
            </InfoLink>
          </li>
        </ul>

        <div className="sv-user-row">
          <span className="sv-avatar" aria-hidden="true">
            {user.initials}
          </span>
          <div className="sv-user-meta">
            <p className="sv-small fw-semibold mb-0 text-truncate">{user.name}</p>
            <p className="sv-caption mb-0 text-truncate">{user.email}</p>
          </div>
        </div>
      </div>
    </>
  )
}

export default SidebarContent