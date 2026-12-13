import { apiRequest } from './api'

function normalizeProject(project) {
  const styleNames = { cinematic: 'Cinematic', anime: 'Anime', '3d': '3D Render' }
  return {
    ...project,
    id: project.id || project._id,
    name: project.name || project.title,
    scenes: Number(project.scenes ?? project.sceneCount ?? 0),
    style: styleNames[project.style] || project.style || 'Cinematic',
  }
}

export async function getProjects() {
  const response = await apiRequest('/projects')
  return response.projects.map(normalizeProject)
}

export async function renameProject(id, name) {
  await apiRequest(`/projects/${encodeURIComponent(id)}`, { method: 'PATCH', body: { name: name.trim() } })
  return getProjects()
}

export async function deleteProject(id) {
  await apiRequest(`/projects/${encodeURIComponent(id)}`, { method: 'DELETE' })
  return getProjects()
}

export async function addProject({ name, scenes, style, aspectRatio, thumbnailSeed }) {
  const styleValues = { Cinematic: 'cinematic', Anime: 'anime', '3D Render': '3d' }
  const response = await apiRequest('/projects', {
    method: 'POST',
    body: { name, scenes, style: styleValues[style] || style, aspectRatio, thumbnailSeed, status: 'completed' },
  })
  return normalizeProject(response.project)
}
