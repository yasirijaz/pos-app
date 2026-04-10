import { invoke } from '@tauri-apps/api/tauri'

export interface UpdateStatus {
  enabled: boolean
  current_version: string
  latest_version?: string | null
  has_update: boolean
  release_url?: string | null
  message: string
}

export const checkForUpdates = () => invoke<UpdateStatus>('check_for_updates')

/** Same version string baked into the desktop build (from Cargo). */
export const getAppVersion = () => invoke<string>('get_app_version')
