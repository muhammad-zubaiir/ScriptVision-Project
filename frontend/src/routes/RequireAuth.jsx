import { Navigate } from 'react-router-dom'
import { isSignedIn } from '../services/authService'

/**
 * Guards the authenticated workspace (spec §35): visiting a
 * private route without being signed in redirects to /login.
 * After signing in, the user lands on the dashboard.
 */
function RequireAuth({ children }) {
  if (!isSignedIn()) {
    return <Navigate to="/login" replace />
  }
  return children
}

export default RequireAuth