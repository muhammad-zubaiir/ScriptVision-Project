import { apiRequest, cacheRead, cacheWrite } from './api'

export const DEFAULT_SETTINGS = {
  defaultStyle: 'cinematic',
  defaultAspectRatio: '16:9',
  autoSave: true,
  notifications: false,
}

export function getSettings() {
  return { ...DEFAULT_SETTINGS, ...(cacheRead('scriptvision:settings') || {}) }
}

export async function updateSettings(patch) {
  const response = await apiRequest('/workspace/settings', { method: 'PATCH', body: patch })
  const settings = { ...DEFAULT_SETTINGS, ...response.settings }
  cacheWrite('scriptvision:settings', settings)
  return settings
}

export function clearSettings() {
  cacheWrite('scriptvision:settings', null)
}
