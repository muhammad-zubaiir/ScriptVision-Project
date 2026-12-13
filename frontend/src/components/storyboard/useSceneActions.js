import { useEffect, useRef, useState } from 'react'
import { useToast } from '../common/Toast'
import { regenerateSceneImage } from '../../services/sceneService'
import { downloadImage } from '../../services/downloadService'

/**
 * Shared regenerate + download logic for the Storyboard and the
 * Scene Editor (spec §28–29). Pass `onScenesChanged` to receive
 * the updated scenes array after each mutation.
 *
 * Guarantees:
 *  - only ONE regeneration at a time (duplicate actions disabled)
 *  - the old image stays visible during regeneration
 *  - exact spec toasts on success
 */
function useSceneActions({ onScenesChanged }) {
  const toast = useToast()
  const [regeneratingId, setRegeneratingId] = useState(null)
  const [downloadingId, setDownloadingId] = useState(null)
  const polling = useRef(null)
  useEffect(() => () => polling.current?.abort(), [])

  const handleRegenerate = async (scene, successMessage) => {
    if (regeneratingId) return // no duplicate generation requests
    setRegeneratingId(scene.id)
    const controller = new AbortController()
    polling.current = controller
    try {
      const board = await regenerateSceneImage(scene.id, controller.signal)
      if (controller.signal.aborted) return
      if (board) onScenesChanged(board.scenes)
      toast.success(successMessage || 'Scene regenerated successfully.')
    } catch (error) {
      if (error.name !== 'AbortError') toast.error(error.message || 'Something went wrong. Please try again.')
    } finally {
      if (!controller.signal.aborted) setRegeneratingId(null)
    }
  }

  const handleDownload = async (scene, filename) => {
    if (!scene?.image || downloadingId) return
    setDownloadingId(scene.id)
    try {
      await downloadImage(scene.image, filename || `scene-${scene.number}.jpg`)
      toast.success('Image downloaded successfully.')
    } catch {
      toast.error('Something went wrong. Please try again.')
    } finally {
      setDownloadingId(null)
    }
  }

  return { regeneratingId, downloadingId, handleRegenerate, handleDownload }
}

export default useSceneActions
