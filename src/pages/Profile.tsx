import { useEffect, useState } from 'react'
import { changePassword, getProfileInfo, ProfileInfo } from '../api/auth'

function Profile() {
  const [profile, setProfile] = useState<ProfileInfo | null>(null)
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [message, setMessage] = useState('')

  useEffect(() => {
    getProfileInfo().then(setProfile).catch(() => setProfile(null))
  }, [])

  const handleChangePassword = async () => {
    try {
      await changePassword(currentPassword, newPassword)
      setCurrentPassword('')
      setNewPassword('')
      setMessage('Password changed successfully.')
    } catch (error) {
      setMessage(String(error))
    }
  }

  return (
    <div className="grid">
      <div>
        <h1 className="page-title">Profile</h1>
        <p className="page-subtitle">Business account information and security settings.</p>
      </div>

      {message ? <p className="pill info">{message}</p> : null}

      <div className="grid grid-2">
        <div className="card">
          <h3>Business Info</h3>
          <div className="list-item">
            <div><strong>Business:</strong> {profile?.business_name || '-'}</div>
            <div><strong>Email:</strong> {profile?.email || '-'}</div>
          </div>
        </div>

        <div className="card">
          <h3>Change Password</h3>
          <div className="grid">
            <div className="form-field">
              <label className="form-label">Current Password</label>
              <input
                className="input"
                type="password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
              />
            </div>
            <div className="form-field">
              <label className="form-label">New Password</label>
              <input
                className="input"
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
              />
            </div>
            <button className="button" onClick={handleChangePassword}>Update Password</button>
          </div>
        </div>
      </div>
    </div>
  )
}

export default Profile
