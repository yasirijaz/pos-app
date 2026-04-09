import { invoke } from '@tauri-apps/api/tauri'

export interface LicenseInfo {
  key: string
  plan_type: 'offline' | 'cloud' | string
  expiry_date: string
  features: string
}

export const saveLicenseKey = (key: string) => invoke<LicenseInfo>('save_license_key', { key })
export const getLicenseInfo = () => invoke<LicenseInfo | null>('get_license_info')
