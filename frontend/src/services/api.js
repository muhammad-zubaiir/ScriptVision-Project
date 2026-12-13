import { pollJob } from './polling.js'
import { pendingFeedback } from './pendingFeedback.js'
const API_BASE = (import.meta.env?.VITE_API_BASE_URL || 'http://localhost:5000/api').replace(/\/+$/, '')
const TOKEN_KEY = 'scriptvision:access-token'
const USER_KEY = 'scriptvision:user'

export const CACHE_KEYS = {
  draft: 'scriptvision:draft',
  session: 'scriptvision:session',
  settings: 'scriptvision:settings',
  viewing: 'scriptvision:viewing',
}

export function cacheRead(key) {
  try {
    const raw = sessionStorage.getItem(key)
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}

export function cacheWrite(key, value) {
  try {
    if (value == null) sessionStorage.removeItem(key)
    else sessionStorage.setItem(key, JSON.stringify(value))
  } catch {
    // The API remains authoritative if browser storage is unavailable.
  }
}

export function cacheRemove(key) {
  try {
    sessionStorage.removeItem(key)
  } catch {
    // Ignore unavailable browser storage.
  }
}

export function getAccessToken() {
  try {
    return sessionStorage.getItem(TOKEN_KEY)
  } catch {
    return null
  }
}

export function setCredentials(token, user) {
  try {
    sessionStorage.setItem(TOKEN_KEY, token)
    sessionStorage.setItem(USER_KEY, JSON.stringify(user))
  } catch {
    throw new Error('Browser storage is unavailable. Enable session storage and try again.')
  }
}

export function readCachedUser() {
  try {
    const raw = sessionStorage.getItem(USER_KEY)
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}

export function writeCachedUser(user) {
  try {
    sessionStorage.setItem(USER_KEY, JSON.stringify(user))
  } catch {
    // The profile can be fetched again from /auth/me.
  }
}

export function clearCredentials() {
  try {
    sessionStorage.removeItem(TOKEN_KEY)
    sessionStorage.removeItem(USER_KEY)
    Object.values(CACHE_KEYS).forEach((key) => sessionStorage.removeItem(key))
  } catch {
    // Ignore unavailable browser storage.
  }
  window.dispatchEvent(new Event('scriptvision:user-changed'))
}

export async function apiRequest(path, options = {}) {
  const method = options.method || 'GET'
  // Polling/autosave already have persistent page feedback. Do not flash a
  // navigation loader on every poll or keystroke.
  const background = (method === 'GET' && (path === '/workspace/generation' || /^\/workspace\/jobs\//.test(path)))
    || (path === '/workspace/draft' && method === 'PUT')
  const end = background ? () => {} : pendingFeedback.begin({ signal: options.signal })
  try { return await requestApi(path, options) } finally { end() }
}

async function requestApi(path, { method = 'GET', body, headers = {}, ...options } = {}) {
  const requestHeaders = new Headers(headers)
  const token = getAccessToken()
  if (token) requestHeaders.set('Authorization', `Bearer ${token}`)
  if (body !== undefined) requestHeaders.set('Content-Type', 'application/json')

  let response
  try {
    response = await fetch(`${API_BASE}${path.startsWith('/') ? path : `/${path}`}`, {
      ...options,
      method,
      headers: requestHeaders,
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch (error) {
    if (error.name === 'AbortError') throw error
    throw new Error(`Cannot reach the ScriptVision backend at ${API_BASE}. Start the backend or set VITE_API_BASE_URL.`, { cause: error })
  }

  // An old account's in-flight response must not populate a new account's cache
  // or clear its credentials after logout/login in the same browser tab.
  if (token && token !== getAccessToken()) throw Object.assign(new Error('Your account changed. Reopen the project.'), { status: 409 })
  if (response.status === 204) return null
  let result
  try {
    result = await response.json()
  } catch {
    // Keep an empty result for endpoints that return no JSON body.
  }
  if (!response.ok) {
    if (response.status === 401 && token) clearCredentials()
    throw Object.assign(new Error(result?.message || `Request failed with status ${response.status}.`), { status: response.status, code: result?.code || '', retryAfterMs: Number(response.headers.get('Retry-After') || 0) * 1000 })
  }
  return result
}

export async function waitForJob(jobId, onUpdate, options = {}) {
  const result = await pollJob((signal) => apiRequest(`/workspace/jobs/${encodeURIComponent(jobId)}`, { signal }), { ...options, onUpdate: (value) => onUpdate?.(value.job) })
  return result.job
}
