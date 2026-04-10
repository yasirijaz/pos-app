import { invoke } from '@tauri-apps/api/tauri'
import { getApiBaseUrlFromEnv } from './config'

/**
 * Resolved API base: `.env` `VITE_API_BASE_URL` first, else value from License & Sync (SQLite).
 * Matches Rust `get_api_base_url` / `get_stored_api_base_url`.
 */
export async function getResolvedApiBaseUrl(): Promise<string> {
  const fromEnv = getApiBaseUrlFromEnv()
  if (fromEnv) {
    return fromEnv
  }
  return getStoredApiBaseUrl()
}

/**
 * Base URL from settings only (SQLite). Prefer `getResolvedApiBaseUrl` for requests.
 */
export const getStoredApiBaseUrl = () => invoke<string>('get_stored_api_base_url')

/**
 * Join path to API base with sane slashes. Path should start with `/`.
 */
export function apiUrl(base: string, path: string): string {
  const b = base.trim().replace(/\/+$/, '')
  const p = path.startsWith('/') ? path : `/${path}`
  return `${b}${p}`
}

/**
 * Headers for authenticated calls once you add a server token/session.
 * Replace with real auth (Bearer token, device id, etc.) when APIs are defined.
 */
export function backendAuthHeaders(): Record<string, string> {
  return {
    'Content-Type': 'application/json',
    // Authorization: `Bearer ${token}`,
  }
}

/**
 * JSON fetch against your API base (when you wire features that need it).
 * Cloud sync is disabled in the app; license checks use dedicated endpoints in Rust.
 */
export async function backendRequest<T>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const base = await getResolvedApiBaseUrl()
  if (!base) {
    throw new Error(
      'API base URL is not configured. Set VITE_API_BASE_URL in .env or save URL on License & Sync.',
    )
  }
  const url = apiUrl(base, path)
  const res = await fetch(url, {
    ...init,
    headers: {
      ...backendAuthHeaders(),
      ...init.headers,
    },
  })
  const text = await res.text()
  if (!res.ok) {
    throw new Error(text || `Request failed (${res.status})`)
  }
  if (!text) {
    return undefined as T
  }
  return JSON.parse(text) as T
}

/**
 * Routes used today in Rust (`lib.rs`) plus placeholders for data you will wire next.
 * Paths are relative to the stored API base (no trailing slash).
 */
export const ApiRoutes = {
  licenseValidate: '/api/license/validate',
  sync: '/api/sync',
  // Future (examples — rename when your backend is ready):
  // products: '/api/products',
  // sales: '/api/sales',
  // brands: '/api/brands',
} as const
