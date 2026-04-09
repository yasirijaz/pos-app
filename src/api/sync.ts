import { invoke } from '@tauri-apps/api/tauri'

export interface SyncStatus {
  state: string
  last_synced_at?: string | null
  can_sync: boolean
  reason?: string | null
}

export const getSyncStatus = () => invoke<SyncStatus>('get_sync_status')
export const syncNow = () => invoke<string>('sync_now')
export const setApiBaseUrl = (url: string) => invoke('set_api_base_url', { url })
export const exportBackup = (targetPath: string) => invoke<string>('export_backup', { targetPath })
export const importBackup = (sourcePath: string) => invoke<string>('import_backup', { sourcePath })
