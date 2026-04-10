/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Same as root `package.json` version (injected in vite.config). */
  readonly VITE_APP_VERSION: string
  /** API base URL from repo root `.env` (no trailing slash). */
  readonly VITE_API_BASE_URL?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
