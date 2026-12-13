import { apiRequest, cacheRead, cacheWrite, waitForJob } from './api.js'
import { normalizeScene } from './sceneData.js'

const VIEWING_KEY = 'scriptvision:viewing'

function normalizeBoard(board) {
  return { ...board, projectId: board.projectId || board.project?._id || board.project?.id, scenes: (board.scenes || []).map(normalizeScene) }
}

function saveBoard(board) {
  const normalized = normalizeBoard(board)
  cacheWrite(VIEWING_KEY, normalized)
  return normalized
}

export async function getStoryboard(projectId) {
  const response = await apiRequest(`/scenes/project/${encodeURIComponent(projectId)}/storyboard`)
  return saveBoard(response)
}

export function getViewing() {
  const board = cacheRead(VIEWING_KEY)
  return board ? normalizeBoard(board) : null
}

export function clearViewing() {
  cacheWrite(VIEWING_KEY, null)
}

export async function saveStoryboard() {
  return getViewing()
}

export async function updateScene(sceneId, changes) {
  const response = await apiRequest(`/scenes/${encodeURIComponent(sceneId)}`, { method: 'PATCH', body: changes })
  const board = getViewing()
  if (!board) return null
  const scenes = board.scenes.map((scene) => scene.id === sceneId ? normalizeScene(response.scene) : scene)
  return saveBoard({ ...board, scenes })
}

export async function saveScenePrompt(sceneId, prompt) {
  if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > 2000) throw new Error('AI image prompt is required and must be at most 2000 characters.')
  const board = await updateScene(sceneId, { prompt: prompt.trim() })
  if (!board) throw new Error('Reopen the storyboard before saving this prompt.')
  return board
}

export async function deleteScene(sceneId) {
  await apiRequest(`/scenes/${encodeURIComponent(sceneId)}`, { method: 'DELETE' })
  const board = getViewing()
  if (!board) return null
  return getStoryboard(board.projectId)
}

export async function addScene() {
  const board = getViewing()
  if (!board?.projectId) throw new Error('Open a saved project before adding a scene.')
  const number = board.scenes.length + 1
  const description = 'A new scene — describe what happens here.'
  const response = await apiRequest(`/scenes/project/${encodeURIComponent(board.projectId)}`, {
    method: 'POST',
    body: {
      title: `Scene ${number}`,
      description,
      content: description,
      number,
      order: number - 1,
      prompt: '',
      imageStatus: 'pending',
    },
  })
  const next = await getStoryboard(board.projectId)
  const scene = normalizeScene(response.scene)
  return { board: next, scene: next.scenes.find((item) => item.id === scene.id) || scene }
}

export async function regenerateSceneImage(sceneId, signal) {
  const board = getViewing()
  if (!board) throw new Error('Open a storyboard before regenerating a scene.')
  const response = await apiRequest(`/scenes/${encodeURIComponent(sceneId)}/regenerate-image`, { method: 'POST', signal })
  const job = response.job
  cacheWrite(VIEWING_KEY, {
    ...board,
    scenes: board.scenes.map((scene) => scene.id === sceneId ? { ...scene, imageStatus: 'generating' } : scene),
  })
  try {
    await waitForJob(job.id, undefined, { signal })
  } catch (error) {
    if (error.name === 'AbortError') throw error
    await getStoryboard(board.projectId)
    throw error
  }
  return getStoryboard(board.projectId)
}
