import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { resumeGeneration } from '../services/generationService'
import Loader from '../components/common/Loader'
import Alert from '../components/common/Alert'

export default function ResumeProject() {
  const { projectId } = useParams()
  const navigate = useNavigate()
  const [error, setError] = useState('')
  useEffect(() => {
    const controller = new AbortController()
    resumeGeneration(projectId, controller.signal).then((session) => {
      if (controller.signal.aborted) return
      const destination = session.status === 'complete' ? `/storyboard/${projectId}`
        : session.status === 'draft' ? '/create-project'
        : session.status === 'analyzing' ? '/scene-analysis'
        : ['generating', 'images-complete'].includes(session.status) ? '/image-generation'
          : session.scenes?.length || session.analysisRecovery?.count ? '/scene-review' : '/scene-analysis'
      navigate(destination, { replace: true })
    }).catch((failure) => { if (failure.name !== 'AbortError') setError(failure.message) })
    return () => controller.abort()
  }, [projectId, navigate])
  return error ? <Alert variant="error" title="Project could not be resumed" actionLabel="Back to Projects" onAction={() => navigate('/dashboard')}>{error}</Alert> : <Loader message="Resuming your project…" />
}
