import { Navigate, Route, Routes } from 'react-router-dom'
import AppLayout from '../components/layout/AppLayout'
import RequireAuth from './RequireAuth'

import Landing from '../pages/Landing'
import Login from '../pages/Login'
import Register from '../pages/Register'
import Dashboard from '../pages/Dashboard'
import CreateProject from '../pages/CreateProject'
import SceneAnalysis from '../pages/SceneAnalysis'
import SceneReview from '../pages/SceneReview'
import ImageGeneration from '../pages/ImageGeneration'
import Storyboard from '../pages/Storyboard'
import SceneEditor from '../pages/SceneEditor'
import Settings from '../pages/Settings'
import ResumeProject from '../pages/ResumeProject'

/**
 * Route map (spec §35).
 * Public pages render on their own; everything nested inside
 * <RequireAuth><AppLayout /></RequireAuth> requires a signed-in
 * user and gets the sidebar + mobile navbar shell.
 */
function AppRoutes() {
  return (
    <Routes>
      {/* ---------- Public ---------- */}
      <Route path="/" element={<Landing />} />
      <Route path="/login" element={<Login />} />
      <Route path="/register" element={<Register />} />

      {/* ---------- Authenticated workspace ---------- */}
      <Route element={<RequireAuth><AppLayout /></RequireAuth>}>
        <Route path="/dashboard" element={<Dashboard />} />
        <Route path="/create-project" element={<CreateProject />} />
        <Route path="/scene-analysis" element={<SceneAnalysis />} />
        <Route path="/scene-review" element={<SceneReview />} />
        <Route path="/image-generation" element={<ImageGeneration />} />
        <Route path="/storyboard/:projectId" element={<Storyboard />} />
        <Route path="/projects/:projectId/resume" element={<ResumeProject />} />
        <Route path="/scene/:sceneId" element={<SceneEditor />} />
        <Route path="/settings" element={<Settings />} />
      </Route>

      {/* Unknown URLs go back to the landing page */}
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}

export default AppRoutes
