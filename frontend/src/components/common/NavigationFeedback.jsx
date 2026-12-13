import { useLayoutEffect, useSyncExternalStore } from 'react'
import { useLocation } from 'react-router-dom'
import { pendingFeedback } from '../../services/pendingFeedback'
import BrandSpinner from './BrandSpinner'

export default function NavigationFeedback() {
  const { key } = useLocation()
  const visible = useSyncExternalStore(pendingFeedback.subscribe, pendingFeedback.getSnapshot, () => false)
  // Drop only presentation from the previous route. Its late completions cannot
  // clear requests belonging to the newly mounted page.
  useLayoutEffect(() => { pendingFeedback.reset(); return () => pendingFeedback.reset() }, [key])
  return visible ? (
    <div className="sv-navigation-feedback" role="status" aria-live="polite">
      <BrandSpinner />
      <span><strong>ScriptVision</strong><span className="sv-caption d-block">Working…</span></span>
    </div>
  ) : null
}
