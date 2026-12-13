import { apiRequest, cacheRead, cacheRemove, cacheWrite, getAccessToken } from './api.js'
import { pollJob } from './polling.js'
import { createSerialQueue } from './serialQueue.js'
import { normalizeScene } from './sceneData.js'
const enqueueDraftMutation = createSerialQueue()
function draftMutation(operation) {
  const token = getAccessToken()
  return enqueueDraftMutation(() => {
    if (token !== getAccessToken()) throw Object.assign(new Error('Your account changed. Reopen the project before saving.'), { status: 409 })
    return operation()
  })
}

const DRAFT_KEY = 'scriptvision:draft'
const SESSION_KEY = 'scriptvision:session'
const VIEWING_KEY = 'scriptvision:viewing'
let pendingImageStart = null

export const STYLE_LABELS = { cinematic: 'Cinematic', anime: 'Anime', '3d': '3D Render' }
export const RATIO_SIZES = { '16:9': [640, 360], '1:1': [600, 600], '9:16': [360, 640] }
export const STYLE_OPTIONS = [
  { value: 'cinematic', label: 'Cinematic', description: 'Film-like lighting and composition', icon: 'bi-camera-reels' },
  { value: 'anime', label: 'Anime', description: 'Stylized, expressive illustration', icon: 'bi-brush' },
  { value: '3d', label: '3D Render', description: 'Polished, computer-generated look', icon: 'bi-boxes' },
]
export const RATIO_OPTIONS = [
  { value: '16:9', label: '16:9', description: 'Landscape', aspect: [16, 9] },
  { value: '1:1', label: '1:1', description: 'Square', aspect: [1, 1] },
  { value: '9:16', label: '9:16', description: 'Portrait', aspect: [9, 16] },
]

function saveSession(session) {
  const normalized = session ? { ...session, scenes: (session.scenes || []).map(normalizeScene) } : null
  cacheWrite(SESSION_KEY, normalized)
  return normalized
}

function mutateSession(mutator) {
  const session = cacheRead(SESSION_KEY)
  if (!session) return null
  const next = JSON.parse(JSON.stringify(session))
  mutator(next)
  return saveSession(next)
}

async function waitForSessionJob(kind, sessionId, jobId, onUpdate, signal) {
  const key = kind === 'analysis' ? 'analysisJob' : 'imageJob'
  const result = await pollJob(async (pollSignal) => {
    const response = await apiRequest('/workspace/generation', { signal: pollSignal })
    const session = response.session
    if (!session || (sessionId && session.id !== sessionId)) throw Object.assign(new Error('Another project is active. Reopen this project from the dashboard.'), { status: 409 })
    if (session[key]?.id !== jobId) throw Object.assign(new Error('This job was replaced. Reopen the project to continue.'), { status: 409 })
    saveSession(session)
    return { session, job: session[key] }
  }, { signal, onUpdate: (value) => onUpdate?.(value.session), timeoutMs: kind === 'image' ? 10 * 60 * 60 * 1000 + 10 * 60 * 1000 : 30 * 60 * 1000 })
  return result.session
}

export async function refreshSession(signal) {
  const response = await apiRequest('/workspace/generation', { signal })
  return saveSession(response.session)
}

export async function resumeGeneration(projectId, signal) {
  const response = await apiRequest(`/workspace/generation/resume/${encodeURIComponent(projectId)}`, { method: 'POST', signal })
  if (response.session?.status === 'draft') cacheWrite(DRAFT_KEY, { ...response.session.config, projectId: response.session.projectId })
  return saveSession(response.session)
}

export function saveDraft(draft) {
  return draftMutation(async () => {
    const response = await apiRequest('/workspace/draft', { method: 'PUT', body: draft })
    cacheWrite(DRAFT_KEY, response.draft)
    return response.draft
  })
}

export function getDraft() {
  return cacheRead(DRAFT_KEY)
}

export function clearDraft() {
  return draftMutation(async () => {
    await apiRequest('/workspace/draft', { method: 'DELETE' })
    cacheRemove(DRAFT_KEY)
  })
}

export function startGeneration(config) {
  return draftMutation(async () => {
  const response = await apiRequest('/workspace/generation', {
    method: 'POST',
    body: {
      requestId: config.requestId,
      projectId: config.projectId,
      name: config.name.trim(),
      script: config.script.trim(),
      style: config.style,
      aspectRatio: config.aspectRatio,
      sceneCount: config.sceneCount,
    },
  })
  cacheWrite(DRAFT_KEY, null)
  cacheWrite(VIEWING_KEY, null)
  return saveSession(response.session)
  })
}

export function getSession() {
  const session = cacheRead(SESSION_KEY)
  return session ? { ...session, scenes: (session.scenes || []).map(normalizeScene) } : null
}

export async function clearSession() {
  await apiRequest('/workspace/generation', { method: 'DELETE', body: { sessionId: getSession()?.id } })
  cacheRemove(SESSION_KEY)
}

export function syncSessionScenes(projectId, scenes) {
  return mutateSession((session) => {
    if (String(session.projectId) === String(projectId)) session.scenes = JSON.parse(JSON.stringify(scenes))
  })
}

export async function returnToScript(config) {
  const session = getSession()
  const draft = { ...config, projectId: session?.projectId }
  await apiRequest('/workspace/generation/return-to-script', { method: 'POST', body: { ...draft, sessionId: session?.id } })
  cacheWrite(DRAFT_KEY, draft)
  cacheRemove(SESSION_KEY)
  return draft
}

export async function analyzeScript(config, onUpdate, signal) {
  void config
  const response = await apiRequest('/workspace/generation/analyze', { method: 'POST', body: { sessionId: getSession()?.id }, signal })
  saveSession(response.session)
  const completed = await waitForSessionJob('analysis', response.session.id, response.job.id, onUpdate, signal)
  return completed.scenes
}

export async function waitForAnalysis(onUpdate, signal) {
  const session = getSession()
  if (!session?.analysisJob?.id) return session
  return waitForSessionJob('analysis', session.id, session.analysisJob.id, onUpdate, signal)
}

export async function completeAnalysis(scenes) {
  return mutateSession((session) => {
    session.scenes = scenes
    if (session.analysisJob?.status === 'completed') session.status = 'analyzed'
  })
}

export async function updateScene(sceneId, changes) {
  const response = await apiRequest(`/workspace/generation/scenes/${encodeURIComponent(sceneId)}`, { method: 'PATCH', body: { ...changes, sessionId: getSession()?.id } })
  return saveSession(response.session)
}

export async function generateImages(onUpdate, signal, retryUncertain = false) {
  const cached = getSession()
  if (cached?.status === 'images-complete') return cached
  const pending = apiRequest('/workspace/generation/images', { method: 'POST', body: { sessionId: cached?.id, ...(retryUncertain ? { retryUncertain: true } : {}) }, signal })
  pendingImageStart = pending
  let response
  try { response = await pending } finally { if (pendingImageStart === pending) pendingImageStart = null }
  saveSession(response.session)
  return waitForSessionJob('image', response.session.id, response.job.id, onUpdate, signal)
}

export function setSceneStatus(sceneId, status) {
  return mutateSession((session) => {
    const scene = session.scenes.find((item) => item.id === sceneId)
    if (scene) scene.imageStatus = status
  })
}

export function setSceneResult(sceneId, url) {
  return mutateSession((session) => {
    const scene = session.scenes.find((item) => item.id === sceneId)
    if (scene) {
      scene.image = url
      scene.imageStatus = 'done'
    }
  })
}

export function normalizeStuckScenes() {
  return mutateSession((session) => {
    session.scenes = (session.scenes || []).map((scene) => ({
      ...scene,
      imageStatus: scene.imageStatus === 'generating' || scene.imageStatus === 'error' ? 'pending' : scene.imageStatus,
    }))
  })
}

export function markGenerationStarted() {
  return mutateSession((session) => { session.status = 'generating' })
}

export async function cancelGeneration() {
  const expectedSessionId = getSession()?.id
  // A cancel click can arrive before the enqueue response gives us its job ID.
  // Await that request, then read authoritative state before cancelling.
  if (pendingImageStart) await pendingImageStart.catch(() => {})
  const session = await refreshSession()
  if (session?.id !== expectedSessionId) throw new Error('Another project is active. Reopen this project before cancelling.')
  if (session?.imageJob?.id) {
    await apiRequest(`/workspace/jobs/${encodeURIComponent(session.imageJob.id)}/cancel`, { method: 'POST' })
  }
  return refreshSession()
}

export async function completeImageGeneration() {
  const response = await apiRequest('/workspace/generation/complete', { method: 'POST', body: { sessionId: getSession()?.id } })
  const session = saveSession(response.session)
  session.projectId = response.project.id || response.project._id
  session.status = 'complete'
  return saveSession(session)
}
