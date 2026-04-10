/**
 * Value from `.env` at build/dev time (`VITE_API_BASE_URL`).
 * Empty string if unset.
 */
export function getApiBaseUrlFromEnv(): string {
  const v = import.meta.env.VITE_API_BASE_URL
  if (typeof v !== 'string') {
    return ''
  }
  return v.trim().replace(/\/+$/, '')
}
