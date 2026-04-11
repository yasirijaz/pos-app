import { useEffect, useState } from 'react'
import { getLicenseInfo, LicenseInfo, saveLicenseKey } from '../api/license'

/** Mask for display only — does not send this to the API. */
function maskLicenseKey(key: string): string {
  if (!key) return ''
  if (key.length <= 4) {
    return '•'.repeat(key.length)
  }
  const prefixLen = Math.min(12, key.length - 4)
  return `${'•'.repeat(prefixLen)}${key.slice(-4)}`
}

function LicensePage() {
  const [inputKey, setInputKey] = useState('')
  const [license, setLicense] = useState<LicenseInfo | null>(null)
  const [message, setMessage] = useState('')

  const refresh = () => {
    getLicenseInfo().then(setLicense).catch(() => setLicense(null))
  }

  useEffect(() => {
    refresh()
  }, [])

  const handleSaveLicense = async () => {
    const trimmed = inputKey.trim()
    if (!trimmed) {
      setMessage(license ? 'Enter your license key again to verify.' : 'Enter a license key.')
      return
    }
    try {
      const data = await saveLicenseKey(trimmed)
      setLicense(data)
      setInputKey('')
      setMessage('License verified and saved.')
    } catch (error) {
      setMessage(String(error))
    }
  }

  return (
    <div className="grid">
      <div>
        <h1 className="page-title">License</h1>
        <p className="page-subtitle">
          License is verified online. Your key is never shown in full — re-enter it to verify again.
        </p>
      </div>

      {message ? <p className="pill info">{message}</p> : null}

      <div className="card" style={{ maxWidth: '600px' }}>
        <h3>License Key</h3>
        <p className="muted" style={{ marginBottom: '1rem' }}>
          {license
            ? 'Saved key is shown masked. Re-enter the full key below to verify with the server.'
            : 'Enter your license key provided by the vendor.'}
        </p>

        {license ? (
          <div className="form-field" style={{ marginBottom: '1rem' }}>
            <label className="form-label">Activated license (hidden)</label>
            <input
              className="input"
              type="text"
              readOnly
              autoComplete="off"
              spellCheck={false}
              aria-label="Masked saved license key"
              value={maskLicenseKey(license.key)}
            />
          </div>
        ) : null}

        <div className="form-field">
          <label className="form-label">
            {license ? 'Re-enter license key to verify' : 'License key'}
          </label>
          <input
            className="input"
            type="password"
            autoComplete="off"
            spellCheck={false}
            placeholder={license ? 'Type your full license key' : 'Enter license key'}
            value={inputKey}
            onChange={(e) => setInputKey(e.target.value)}
          />
        </div>

        <div style={{ marginTop: '0.75rem' }}>
          <button className="button" onClick={handleSaveLicense}>
            {license ? 'Verify license' : 'Validate &amp; save'}
          </button>
        </div>

        {license ? (
          <div className="list-item" style={{ marginTop: '1.5rem' }}>
            <div>
              <strong>Plan:</strong> {license.plan_type}
            </div>
            <div>
              <strong>Expiry:</strong> {license.expiry_date}
            </div>
          </div>
        ) : (
          <p className="muted" style={{ marginTop: '1.5rem' }}>
            No license saved yet.
          </p>
        )}
      </div>
    </div>
  )
}

export default LicensePage
