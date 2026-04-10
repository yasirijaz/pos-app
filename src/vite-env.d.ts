/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** API base URL from repo root `.env` (no trailing slash). */
  readonly VITE_API_BASE_URL?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
