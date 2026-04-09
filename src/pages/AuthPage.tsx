import { useState } from 'react'
import { activateStaticLicense, AuthState, login, setupFirstUser } from '../api/auth'
import appLogo from '../../src-tauri/icons/logo.png'

interface Props {
  authState: AuthState
  onAuthed: () => void
}

function AuthPage({ authState, onAuthed }: Props) {
  const [licenseKey, setLicenseKey] = useState('')
  const [businessName, setBusinessName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [message, setMessage] = useState('')

  const handleActivateLicense = async () => {
    try {
      await activateStaticLicense(licenseKey)
      onAuthed()
    } catch (error) {
      setMessage(String(error))
    }
  }

  const handleSetup = async () => {
    try {
      await setupFirstUser(businessName, email, password)
      onAuthed()
    } catch (error) {
      setMessage(String(error))
    }
  }

  const handleSubmit = async () => {
    try {
      await login(email, password)
      onAuthed()
    } catch (error) {
      setMessage(String(error))
    }
  }

  return (
    <div className="auth-shell">
      <div className="card auth-card">
        <div className="auth-logo-wrap">
          <img src={appLogo} alt="Business logo" className="auth-logo" />
        </div>
        <h2>
          {authState.requires_license_activation
            ? 'Activate License'
            : authState.needs_setup
            ? 'First Time Setup'
            : 'Login'}
        </h2>
        <p className="muted">
          {authState.requires_license_activation
            ? 'Enter the build license key to unlock this software.'
            : authState.needs_setup
            ? 'Set business name, email, and password for first-time use.'
            : 'Enter your credentials to access the software.'}
        </p>
        {message ? <p className="pill danger">{message}</p> : null}
        <div className="grid" style={{ marginTop: '0.5rem' }}>
          {authState.requires_license_activation ? (
            <div className="form-field">
              <label className="form-label">License Key</label>
              <input className="input" value={licenseKey} onChange={(e) => setLicenseKey(e.target.value)} />
            </div>
          ) : null}
          {!authState.requires_license_activation && authState.needs_setup ? (
            <div className="form-field">
              <label className="form-label">Business Name</label>
              <input className="input" value={businessName} onChange={(e) => setBusinessName(e.target.value)} />
            </div>
          ) : null}
          {!authState.requires_license_activation ? (
            <div className="form-field">
              <label className="form-label">Email</label>
              <input className="input" value={email} onChange={(e) => setEmail(e.target.value)} />
            </div>
          ) : null}
          {!authState.requires_license_activation ? (
            <div className="form-field">
              <label className="form-label">Password</label>
              <input className="input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} />
            </div>
          ) : null}
        </div>
        <div style={{ marginTop: '0.9rem' }}>
          {authState.requires_license_activation ? (
            <button className="button" onClick={handleActivateLicense}>Activate License</button>
          ) : authState.needs_setup ? (
            <button className="button" onClick={handleSetup}>Save Setup</button>
          ) : (
            <button className="button" onClick={handleSubmit}>Login</button>
          )}
        </div>
      </div>
    </div>
  )
}

export default AuthPage
