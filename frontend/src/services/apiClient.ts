import axios, { type AxiosError, type InternalAxiosRequestConfig } from 'axios'
import { remembersSession, useAuthStore } from '../stores/authStore'
import type { AuthUser } from '../types/auth'

export const apiBaseUrl = (import.meta.env.VITE_API_URL?.trim() || '/api').replace(/\/+$/, '')

const apiClient = axios.create({ baseURL: apiBaseUrl, withCredentials: true, timeout: 10000, headers: { 'Content-Type': 'application/json' } })
let refreshPromise: Promise<string | null> | null = null
let logoutPromise: Promise<void> | null = null
const publicAuthPaths = new Set([
  '/auth/login', '/auth/register', '/auth/refresh', '/auth/logout',
  '/auth/forgot-password', '/auth/verify-otp', '/auth/reset-password',
])

function readCookie(name: string) { return document.cookie.split('; ').find((item) => item.startsWith(`${name}=`))?.split('=').slice(1).join('=') }

apiClient.interceptors.request.use((config) => {
  const token = useAuthStore.getState().accessToken
  if (token) config.headers.Authorization = `Bearer ${token}`
  if (config.data instanceof FormData) delete config.headers['Content-Type']
  if (config.url === '/auth/refresh' || config.url === '/auth/logout') {
    const csrfToken = readCookie('csrfToken') ?? useAuthStore.getState().csrfToken
    if (csrfToken) config.headers['x-csrf-token'] = csrfToken
  }
  return config
})

apiClient.interceptors.response.use((response) => response, async (error: AxiosError) => {
  const original = error.config as (InternalAxiosRequestConfig & { _retry?: boolean }) | undefined
  if (error.response?.status !== 401 || !original || original._retry || logoutPromise ||
      publicAuthPaths.has(original.url ?? '') || !useAuthStore.getState().accessToken) throw error
  original._retry = true
  refreshPromise ??= refreshSession().finally(() => { refreshPromise = null })
  const token = await refreshPromise
  if (!token || logoutPromise) throw error
  original.headers.Authorization = `Bearer ${token}`
  return apiClient(original)
})

async function refreshSession() {
  const { accessToken } = useAuthStore.getState()
  const remember = remembersSession()
  try {
    const { data } = await apiClient.post<{ data: { accessToken: string; user: AuthUser; csrfToken: string } }>(
      '/auth/refresh', { remember },
    )
    if (useAuthStore.getState().accessToken !== accessToken) return null
    const session = data.data
    useAuthStore.getState().setSession(session.accessToken, session.user, remember, session.csrfToken)
    return session.accessToken
  } catch (error) {
    if (!logoutPromise && useAuthStore.getState().accessToken === accessToken &&
        axios.isAxiosError(error) && [401, 403].includes(error.response?.status ?? 0)) {
      useAuthStore.getState().clearSession()
    }
    return null
  }
}

export function logout() {
  logoutPromise ??= (async () => {
    await refreshPromise
    await apiClient.post('/auth/logout', {})
    useAuthStore.getState().clearSession()
  })().finally(() => { logoutPromise = null })
  return logoutPromise
}

export default apiClient
