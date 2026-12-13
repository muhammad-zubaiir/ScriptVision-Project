import { apiRequest, cacheWrite, clearCredentials, getAccessToken, readCachedUser, setCredentials, writeCachedUser } from './api'

const USER_CHANGED_EVENT = 'scriptvision:user-changed'

function initials(name = '') {
  return name.trim().split(/\s+/).map((part) => part[0] || '').join('').slice(0, 2).toUpperCase()
}

function displayUser(user) {
  return { ...user, provider: user.provider || 'password', initials: initials(user.name) }
}

function notifyUserChanged() {
  window.dispatchEvent(new Event(USER_CHANGED_EVENT))
}

async function hydrateWorkspace() {
  const resources = [
    ['/workspace/draft', 'draft'],
    ['/workspace/generation', 'session'],
    ['/workspace/settings', 'settings'],
  ]
  await Promise.allSettled(resources.map(async ([path, key]) => {
    const response = await apiRequest(path)
    cacheWrite(`scriptvision:${key}`, response[key] ?? null)
  }))
}

export function getCurrentUser() {
  const user = readCachedUser()
  return user ? displayUser(user) : { name: 'Demo User', email: 'demo@scriptvision.app', initials: 'DU' }
}

export function isSignedIn() {
  return Boolean(getAccessToken() && readCachedUser())
}

export async function login({ email, password }) {
  const result = await apiRequest('/auth/login', { method: 'POST', body: { email, password } })
  const user = displayUser(result.user)
  setCredentials(result.token, user)
  notifyUserChanged()
  await hydrateWorkspace()
  return user
}

export async function register({ name, email, password }) {
  const result = await apiRequest('/auth/register', { method: 'POST', body: { name, email, password } })
  const user = displayUser(result.user)
  setCredentials(result.token, user)
  notifyUserChanged()
  await hydrateWorkspace()
  return user
}


export async function logout() {
  try {
    if (getAccessToken()) await apiRequest('/auth/logout', { method: 'POST' })
  } finally {
    clearCredentials()
  }
}

export async function updateProfile({ name, email }) {
  const result = await apiRequest('/auth/me', { method: 'PATCH', body: { name, email } })
  const user = displayUser(result.user)
  writeCachedUser(user)
  notifyUserChanged()
  return user
}

export async function deleteAccount() {
  await apiRequest('/workspace/account', { method: 'DELETE' })
  clearCredentials()
  try {
    localStorage.removeItem('scriptvision:theme')
    localStorage.removeItem('scriptvision:remembered-username')
  } catch {
    // Ignore unavailable browser storage.
  }
  notifyUserChanged()
}
