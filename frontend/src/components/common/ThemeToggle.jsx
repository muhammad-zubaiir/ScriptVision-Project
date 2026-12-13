import { useEffect, useState } from 'react'
import {
  getThemePreference,
  resolveTheme,
  setThemePreference,
} from '../../services/themeService'

/**
 * Global light/dark quick toggle — rendered ONCE in App.jsx, so
 * it is available on EVERY screen: landing, login, register and
 * the whole workspace.
 *
 * Two-state behaviour: switches explicitly between light and
 * dark. The full Light / Dark / System control lives in Settings
 * → Appearance; when the preference is "System", this button
 * works on whatever the OS currently resolves to.
 *
 * The icon tracks the RESOLVED theme by observing the
 * data-bs-theme attribute — so it stays correct even when the
 * theme is changed elsewhere (Settings, or the OS itself).
 */
function ThemeToggle() {
  const [isDark, setIsDark] = useState(
    () => resolveTheme(getThemePreference()) === 'dark',
  )

  useEffect(() => {
    const observer = new MutationObserver(() => {
      setIsDark(document.documentElement.getAttribute('data-bs-theme') === 'dark')
    })
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-bs-theme'],
    })
    return () => observer.disconnect()
  }, [])

  const handleClick = () => {
    setThemePreference(isDark ? 'light' : 'dark')
    // The MutationObserver notices the attribute change and
    // updates the icon — no manual state sync needed here.
  }

  return (
    <button
      type="button"
      className="sv-theme-fab"
      onClick={handleClick}
      aria-label={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
      aria-pressed={isDark}
      title="Toggle light / dark theme — more options in Settings"
    >
      <i className={`bi ${isDark ? 'bi-sun' : 'bi-moon-stars'}`} aria-hidden="true"></i>
    </button>
  )
}

export default ThemeToggle