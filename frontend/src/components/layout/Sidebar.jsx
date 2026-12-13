import { useEffect, useState } from 'react'
import { Link, NavLink } from 'react-router-dom'
import Brand from './Brand'
import { InfoLink } from '../common/InfoModals'
import { getCurrentUser } from '../../services/authService'
import logo from '../../assets/scriptvision-logo.png'

const COLLAPSE_KEY = 'scriptvision:sidebar-collapsed'

const NAV_ITEMS = [
  { to: '/dashboard', icon: 'bi-grid-1x2', label: 'Projects' },
]

const BOTTOM_ITEMS = [
  { to: '/settings', icon: 'bi-gear', label: 'Settings' },
]

function readCollapsed() {
  try {
    return localStorage.getItem(COLLAPSE_KEY) === '1'
  } catch {
    return false
  }
}

/** Icon tile used when collapsed — label revealed on hover-expand. */
function RailLink({ to, icon, label }) {
  return (
    <NavLink to={to} className="sv-side-link sv-rail-link" title={label}>
      <i className={`bi ${icon}`} aria-hidden="true"></i>
      <span className="sv-rail-label">{label}</span>
      <span className="visually-hidden">{label}</span>
    </NavLink>
  )
}

/**
 * Desktop sidebar — 248px expanded ⇄ 80px collapsed icon rail with
 * hover-expand preview. Help opens the Help Center modal in both
 * states. Preference persisted; hidden below 992px (mobile = drawer).
 */
function Sidebar() {
  const [collapsed, setCollapsed] = useState(() => readCollapsed())
  const user = getCurrentUser()

  useEffect(() => {
    try {
      localStorage.setItem(COLLAPSE_KEY, collapsed ? '1' : '0')
    } catch {
      /* ignore */
    }
  }, [collapsed])

  /* ---------- COLLAPSED (hover-expand rail) ---------- */
  if (collapsed) {
    return (
      <aside className="sv-sidebar sv-sidebar-collapsed" aria-label="Sidebar (collapsed)">
        <Link
          to="/dashboard"
          className="sv-brand-icon"
          title="ScriptVision"
          aria-label="ScriptVision"
        >
          <img src={logo} alt="" className="sv-rail-logo" />
          <span className="sv-rail-label">ScriptVision</span>
        </Link>

        <Link
          to="/create-project"
          className="sv-rail-new"
          title="New Project"
          aria-label="New Project"
        >
          <i className="bi bi-plus-lg" aria-hidden="true"></i>
          <span className="sv-rail-label">New Project</span>
        </Link>

        <nav className="sv-rail-nav" aria-label="Main navigation">
          <ul className="list-unstyled d-flex flex-column gap-1 mb-0">
            {NAV_ITEMS.map((item) => (
              <li key={item.to}>
                <RailLink {...item} />
              </li>
            ))}
          </ul>
        </nav>

        <div className="sv-rail-bottom">
          {BOTTOM_ITEMS.map((item) => (
            <RailLink key={item.to} {...item} />
          ))}

          <InfoLink type="help" linkClassName="sv-side-link sv-rail-link" title="Help">
            <i className="bi bi-question-circle" aria-hidden="true"></i>
            <span className="sv-rail-label">Help</span>
            <span className="visually-hidden">Help</span>
          </InfoLink>

          <button
            type="button"
            className="sv-rail-avatar"
            title={`${user.name} (${user.email})`}
            aria-label="Account"
          >
            <span className="sv-rail-initials">{user.initials}</span>
            <span className="sv-rail-label">{user.name}</span>
          </button>

          <button
            type="button"
            className="sv-side-link sv-rail-link"
            onClick={() => setCollapsed(false)}
            title="Expand sidebar"
            aria-label="Expand sidebar"
          >
            <i className="bi bi-chevron-double-right" aria-hidden="true"></i>
            <span className="sv-rail-label">Expand</span>
            <span className="visually-hidden">Expand sidebar</span>
          </button>
        </div>
      </aside>
    )
  }

  /* ---------- EXPANDED ---------- */
  return (
    <aside className="sv-sidebar">
      <div className="d-flex flex-column h-100">
        <div className="d-flex align-items-center justify-content-between mb-4">
          <Brand />
          <button
            type="button"
            className="sv-icon-btn sv-sidebar-toggle"
            onClick={() => setCollapsed(true)}
            title="Collapse sidebar"
            aria-label="Collapse sidebar"
          >
            <i className="bi bi-chevron-double-left" aria-hidden="true"></i>
          </button>
        </div>

        <Link to="/create-project" className="btn btn-primary w-100 mb-4">
          <i className="bi bi-plus-lg me-2" aria-hidden="true"></i>
          New Project
        </Link>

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
              {user.role === 'admin' && <span className="sv-caption fw-semibold">Admin</span>}
            </div>
          </div>
        </div>
      </div>
    </aside>
  )
}

export default Sidebar
