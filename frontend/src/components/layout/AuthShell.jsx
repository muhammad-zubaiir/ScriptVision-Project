import { Link } from 'react-router-dom'
import Brand from './Brand'

const PANEL_FRAMES = [
  { seed: 'sv-auth-street', caption: 'Scene 01', alt: 'A rain-soaked city street at night' },
  { seed: 'sv-auth-bridge', caption: 'Scene 02', alt: 'A stranger standing on a bridge at dawn' },
  { seed: 'sv-auth-city', caption: 'Scene 03', alt: 'Sunrise light over a city skyline' },
]

/**
 * Left marketing panel — shared by Login and Register.
 * Deliberately dark in BOTH themes (same treatment as the
 * landing Features band): brand, uppercase gradient statement,
 * a mini storyboard gallery, and the product flow line.
 * Hidden below 992px, where the form takes the full screen.
 */
function AuthPanel() {
  return (
    <aside className="sv-auth-panel">
      <div className="sv-auth-panel-top">
        <Brand to="/" />
      </div>

      <div className="sv-auth-panel-body">
        <h2 className="sv-auth-panel-title">
          Your Script,
          <br />
          <span className="sv-auth-panel-accent">Visualized</span>
        </h2>
        <p className="sv-auth-panel-text">
          Paste a story and watch it become a scene-by-scene storyboard —
          illustrated by AI.
        </p>

        <div className="sv-auth-panel-gallery">
          {PANEL_FRAMES.map((frame) => (
            <figure className="mb-0" key={frame.seed}>
              <img
                src={`https://picsum.photos/seed/${frame.seed}/300/200.jpg`}
                alt={frame.alt}
                loading="lazy"
              />
              <figcaption className="sv-caption text-center mb-0">
                {frame.caption}
              </figcaption>
            </figure>
          ))}
        </div>
      </div>

      <p className="sv-auth-panel-foot">
        <span>
          <i className="bi bi-file-text me-1" aria-hidden="true"></i>Script
        </span>
        <i className="bi bi-arrow-right" aria-hidden="true"></i>
        <span>
          <i className="bi bi-list-check me-1" aria-hidden="true"></i>Scenes
        </span>
        <i className="bi bi-arrow-right" aria-hidden="true"></i>
        <span>
          <i className="bi bi-film me-1" aria-hidden="true"></i>Storyboard
        </span>
      </p>
    </aside>
  )
}

/**
 * Shared auth layout: dark brand panel (desktop) + open form
 * column with the reference heading style. `accent` renders as
 * the gradient word inside the uppercase title.
 */
function AuthShell({ title, accent, subtitle, children, footer }) {
  return (
    <div className="sv-auth-page">
      <div className="sv-auth-layout">
        <AuthPanel />

        <main className="sv-auth-main">
          <Link to="/" className="sv-auth-back">
            <i className="bi bi-arrow-left" aria-hidden="true"></i>
            Back to home
          </Link>

          <div className="sv-auth-wrap">
            {/* Brand sits in the form area only on mobile
                (the panel owns it on desktop) */}
            <div className="d-lg-none text-center mb-4">
              <Brand to="/" />
            </div>

            <h1 className="sv-auth-title">
              {title}
              {accent ? (
                <>
                  {' '}
                  <span className="sv-accent">{accent}</span>
                </>
              ) : null}
            </h1>
            <p className="sv-auth-subtitle">{subtitle}</p>

            {children}

            {footer && <p className="sv-auth-footer text-center">{footer}</p>}
          </div>

          <p className="sv-auth-copyright mb-0">
            © {new Date().getFullYear()} ScriptVision
          </p>
        </main>
      </div>
    </div>
  )
}

export default AuthShell