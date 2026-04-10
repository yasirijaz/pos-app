import { listen } from '@tauri-apps/api/event'
import { invoke } from '@tauri-apps/api/tauri'

export const GOOGLE_DRIVE_OAUTH_EVENT = 'google-drive-oauth'

export type GoogleDriveStatus = {
  connected: boolean
}

export type GoogleDriveOAuthResult = {
  ok: boolean
  error?: string | null
}

export async function googleDriveGetStatus(): Promise<GoogleDriveStatus> {
  return invoke('google_drive_get_status')
}

/** Starts OAuth in a background thread; listen for `GOOGLE_DRIVE_OAUTH_EVENT` for success or failure. */
export async function googleDriveConnect(): Promise<void> {
  return invoke('google_drive_connect')
}

export async function onGoogleDriveOAuthResult(
  handler: (result: GoogleDriveOAuthResult) => void,
): Promise<() => void> {
  return listen<GoogleDriveOAuthResult>(GOOGLE_DRIVE_OAUTH_EVENT, (event) => {
    handler(event.payload)
  })
}

export async function googleDriveDisconnect(): Promise<void> {
  return invoke('google_drive_disconnect')
}

export async function googleDriveBackupNow(): Promise<string> {
  return invoke('google_drive_backup_now')
}
