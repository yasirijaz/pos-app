import { invoke } from '@tauri-apps/api/tauri'

export interface AuthState {
  needs_setup: boolean
  is_logged_in: boolean
  business_name: string
  email?: string | null
  requires_license_activation: boolean
}

export const getAuthState = () => invoke<AuthState>('get_auth_state')
export const activateLicense = (licenseKey: string) =>
  invoke('activate_license', { licenseKey })
export const setupFirstUser = (businessName: string, username: string, password: string) =>
  invoke('setup_first_user', { businessName, username, password })
export const login = (username: string, password: string) => invoke('login', { username, password })
export const logout = () => invoke('logout')

/** Re-checks license + device binding with the server (also used on a timer). */
export const periodicLicenseCheck = () => invoke<void>('periodic_license_check')

/** Stable device id sent with license requests (support / debugging). */
export const getInstallationDeviceId = () => invoke<string>('get_installation_device_id')

export interface ProfileInfo {
  business_name: string
  email: string
}

export const getProfileInfo = () => invoke<ProfileInfo>('get_profile_info')
export const changePassword = (currentPassword: string, newPassword: string) =>
  invoke('change_password', { currentPassword, newPassword })
