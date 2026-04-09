import { invoke } from '@tauri-apps/api/tauri'

export interface AuthState {
  needs_setup: boolean
  is_logged_in: boolean
  business_name: string
  email?: string | null
}

export const getAuthState = () => invoke<AuthState>('get_auth_state')
export const login = (username: string, password: string) => invoke('login', { username, password })
export const logout = () => invoke('logout')

export interface ProfileInfo {
  business_name: string
  email: string
}

export const getProfileInfo = () => invoke<ProfileInfo>('get_profile_info')
export const changePassword = (currentPassword: string, newPassword: string) =>
  invoke('change_password', { currentPassword, newPassword })
