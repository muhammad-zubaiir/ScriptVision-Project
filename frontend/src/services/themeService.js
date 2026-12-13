/* ============================================================
   ScriptVision — Theme Service
   ------------------------------------------------------------
   DARK-ONLY. The app ships a single theme: the <html> element
   is permanently pinned to data-bs-theme="dark", which drives
   every --sv-* token in variables.css and Bootstrap's own
   dark color mode.

   Any legacy "scriptvision:theme" value from the multi-theme
   era is ignored (and cleared once for tidiness).

   The functions keep their original names so main.jsx's
   initTheme() call — and any future code that imported them —
   continues to work unchanged.
   ============================================================ */

const LEGACY_STORAGE_KEY = 'scriptvision:theme'

/** Always resolves to dark. */
export function resolveTheme() {
  return 'dark'
}

/** Reads nothing — dark is the only theme. */
export function getThemePreference() {
  return 'dark'
}

/** Pins the document to dark. */
export function applyTheme() {
  document.documentElement.setAttribute('data-bs-theme', 'dark')
}

/** Same as applyTheme — dark is the only possibility. */
export function setThemePreference() {
  applyTheme()
  return 'dark'
}

/**
 * Called once at startup (main.jsx): pin dark, remove any stale
 * multi-theme preference from earlier versions.
 */
export function initTheme() {
  applyTheme()
  try {
    localStorage.removeItem(LEGACY_STORAGE_KEY)
  } catch {
    /* ignore */
  }
  return 'dark'
}