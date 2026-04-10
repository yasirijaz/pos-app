import { invoke } from '@tauri-apps/api/tauri'

export interface SyncStatus {
  state: string
  last_synced_at?: string | null
  can_sync: boolean
  reason?: string | null
}

export const getSyncStatus = () => invoke<SyncStatus>('get_sync_status')
export const syncNow = () => invoke<string>('sync_now')

/** Kept for compatibility; cloud sync is disabled in the desktop app. */
export const setApiBaseUrl = (url: string) => invoke('set_api_base_url', { url })

export const exportBackup = (targetPath: string) =>
  invoke<string>('export_backup', { targetPath })

/** Writes a timestamped `pos-backup-*.db` into the configured backup folder. */
export const exportBackupToFolder = () => invoke<string>('export_backup_to_folder')

export const importBackup = (sourcePath: string) => invoke<string>('import_backup', { sourcePath })

export const getBackupDirectory = () => invoke<string>('get_backup_directory')
export const setBackupDirectory = (path: string) => invoke('set_backup_directory', { path })
