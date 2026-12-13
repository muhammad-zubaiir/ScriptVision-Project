import { Outlet } from 'react-router-dom'
import { useEffect, useState } from 'react'
import { apiRequest, cacheWrite } from '../../services/api'
import Loader from '../common/Loader'
import Alert from '../common/Alert'
import Navbar from './Navbar'
import Sidebar from './Sidebar'
import MobileSidebar from './MobileSidebar'

/**
 * Workspace shell: desktop sidebar + mobile navbar/drawer + the
 * content column. The temporary floating theme toggle is gone —
 * appearance now lives in Settings → Appearance (Step 12).
 */
function AppLayout() {
  const [ready, setReady] = useState(false)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    Promise.all([['/workspace/generation', 'session'], ['/workspace/draft', 'draft'], ['/workspace/settings', 'settings']].map(async ([path, key]) => {
      const result = await apiRequest(path, { signal: controller.signal })
      controller.signal.throwIfAborted()
      cacheWrite(`scriptvision:${key}`, result[key])
    })).then(() => setReady(true)).catch((failure) => {
      if (failure.name !== 'AbortError') setError(failure.message)
    })
    return () => controller.abort()
  }, [attempt])
  return (
    <div className="sv-app">
      {/* Accessibility: keyboard users can jump past the sidebar */}
      <a className="sv-skip-link" href="#main-content">
        Skip to content
      </a>

      <Sidebar />
      <MobileSidebar />

      <div className="sv-app-main">
        <Navbar />
        <main className="sv-content" id="main-content" tabIndex={-1}>
          {ready ? <Outlet /> : error ? <Alert variant="error" title="Workspace could not be restored" actionLabel="Retry" onAction={() => { setError(''); setAttempt((value) => value + 1) }}>{error}</Alert> : <Loader message="Restoring your workspace…" />}
        </main>
      </div>
    </div>
  )
}

export default AppLayout
