import { useState } from 'react'
import { activateLicense, AuthState, login, setupFirstUser } from '../api/auth'
import appLogo from '../../src-tauri/icons/logo.png'

interface Props {
  authState: AuthState
  onAuthed: () => Promise<void>
}

function AuthPage({ authState, onAuthed }: Props) {
  const [licenseKey, setLicenseKey] = useState('')
  const [businessName, setBusinessName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [message, setMessage] = useState('')
  const isLicenseStep = authState.requires_license_activation
  const isSetupStep = !isLicenseStep && authState.needs_setup

  const handleActivateLicense = async () => {
    try {
      await activateLicense(licenseKey)
      setMessage('')
      await onAuthed()
    } catch (error) {
      setMessage(String(error))
    }
  }

  const handleSetup = async () => {
    try {
      await setupFirstUser(businessName, email, password)
      await onAuthed()
    } catch (error) {
      setMessage(String(error))
    }
  }

  const handleSubmit = async () => {
    try {
      await login(email, password)
      await onAuthed()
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
          {isLicenseStep
            ? authState.needs_setup
              ? 'Activate License'
              : 'Verify License'
            : isSetupStep
            ? 'First Time Setup'
            : 'Login'}
        </h2>
        <p className="muted">
          {isLicenseStep
            ? authState.needs_setup
              ? 'Enter your license key. It is verified online and linked to this computer for future checks.'
              : 'Your license must be verified again for this computer (e.g. after a reset or if it was revoked). Enter the same key you used before.'
            : isSetupStep
            ? 'Set business name, email, and password for first-time use.'
            : 'Enter your credentials to access the software.'}
        </p>
        {message ? <p className="pill danger">{message}</p> : null}
        <div className="grid" style={{ marginTop: '0.5rem' }}>
          {isLicenseStep ? (
            <div className="form-field">
              <label className="form-label">License Key</label>
              <input className="input" value={licenseKey} onChange={(e) => setLicenseKey(e.target.value)} />
            </div>
          ) : null}
          {isSetupStep ? (
            <div className="form-field">
              <label className="form-label">Business Name</label>
              <input className="input" value={businessName} onChange={(e) => setBusinessName(e.target.value)} />
            </div>
          ) : null}
          {!isLicenseStep ? (
            <div className="form-field">
              <label className="form-label">Email</label>
              <input className="input" value={email} onChange={(e) => setEmail(e.target.value)} />
            </div>
          ) : null}
          {!isLicenseStep ? (
            <div className="form-field">
              <label className="form-label">Password</label>
              <input className="input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} />
            </div>
          ) : null}
        </div>
        <div style={{ marginTop: '0.9rem' }}>
          {isLicenseStep ? (
            <button className="button" onClick={handleActivateLicense}>Activate License</button>
          ) : isSetupStep ? (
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
