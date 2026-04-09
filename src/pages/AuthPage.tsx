import { useState } from 'react'
import { AuthState, login } from '../api/auth'
import appLogo from '../../src-tauri/icons/logo.png'

interface Props {
  authState: AuthState
  onAuthed: () => void
}

function AuthPage({ authState, onAuthed }: Props) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [message, setMessage] = useState('')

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
        <h2>Login</h2>
        <p className="muted">
          Enter your credentials to access the software.
        </p>
        {authState.needs_setup ? (
          <p className="pill info">
            This build has no configured account. Rebuild using `npm run tauri build` to set business email and password.
          </p>
        ) : null}
        {message ? <p className="pill danger">{message}</p> : null}
        <div className="grid" style={{ marginTop: '0.5rem' }}>
          <div className="form-field">
            <label className="form-label">Email</label>
            <input className="input" value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
          <div className="form-field">
            <label className="form-label">Password</label>
            <input className="input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} />
          </div>
        </div>
        <div style={{ marginTop: '0.9rem' }}>
          <button className="button" onClick={handleSubmit} disabled={authState.needs_setup}>Login</button>
        </div>
      </div>
    </div>
  )
}

export default AuthPage
