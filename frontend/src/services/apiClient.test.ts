import { AxiosError, type AxiosResponse, type InternalAxiosRequestConfig } from 'axios'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useAuthStore } from '../stores/authStore'
import apiClient, { logout } from './apiClient'

const originalAdapter = apiClient.defaults.adapter

function response(config: InternalAxiosRequestConfig, status: number, data: unknown = {}): AxiosResponse {
  return { config, status, statusText: String(status), headers: {}, data }
}

afterEach(() => {
  apiClient.defaults.adapter = originalAdapter
  useAuthStore.getState().clearSession()
})

describe('auth session requests', () => {
  it('keeps an unremembered session in session storage after refresh', async () => {
    useAuthStore.getState().setSession('expired', undefined, false, 'csrf')
    const adapter = vi.fn(async (config: InternalAxiosRequestConfig) => {
      if (config.url === '/auth/refresh') {
        expect(JSON.parse(config.data)).toEqual({ remember: false })
        return response(config, 200, { data: { accessToken: 'renewed', csrfToken: 'new-csrf' } })
      }
      if (config.headers.Authorization === 'Bearer expired') {
        throw new AxiosError('Expired', undefined, config, undefined, response(config, 401))
      }
      expect(config.headers.Authorization).toBe('Bearer renewed')
      return response(config, 200)
    })
    apiClient.defaults.adapter = adapter

    await apiClient.get('/auth/me')

    expect(adapter).toHaveBeenCalledTimes(3)
    expect(localStorage.getItem('studyflow_access_token')).toBeNull()
    expect(sessionStorage.getItem('studyflow_access_token')).toBe('renewed')
  })

  it('requests server logout before clearing the local session', async () => {
    useAuthStore.getState().setSession('active', undefined, true, 'csrf')
    const adapter = vi.fn(async (config: InternalAxiosRequestConfig) => {
      expect(config.url).toBe('/auth/logout')
      expect(config.headers['x-csrf-token']).toBe('csrf')
      expect(useAuthStore.getState().accessToken).toBe('active')
      return response(config, 200)
    })
    apiClient.defaults.adapter = adapter

    await logout()

    expect(adapter).toHaveBeenCalledOnce()
    expect(useAuthStore.getState().accessToken).toBeNull()
  })
})
