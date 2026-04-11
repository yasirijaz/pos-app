import { useEffect, useState } from 'react'
import { getLicenseInfo, LicenseInfo, saveLicenseKey } from '../api/license'

function LicensePage() {
  const [licenseKey, setLicenseKey] = useState('')
  const [license, setLicense] = useState<LicenseInfo | null>(null)
  const [message, setMessage] = useState('')

  const refresh = () => {
    getLicenseInfo().then(setLicense).catch(() => setLicense(null))
  }

  useEffect(() => {
    refresh()
  }, [])

  const handleSaveLicense = async () => {
    try {
      const data = await saveLicenseKey(licenseKey)
      setLicense(data)
      setMessage('License saved and verified.')
    } catch (error) {
      setMessage(String(error))
    }
  }

  return (
    <div className="grid">
      <div>
        <h1 className="page-title">License</h1>
        <p className="page-subtitle">
          License is verified online to enable premium features.
        </p>
      </div>

      {message ? <p className="pill info">{message}</p> : null}

      <div className="card" style={{ maxWidth: '600px' }}>
        <h3>License Key</h3>
        <p className="muted" style={{ marginBottom: '1rem' }}>
          Enter your license key provided by the vendor.
        </p>
        <input
          className="input"
          placeholder="Enter license key"
          value={licenseKey}
          onChange={(e) => setLicenseKey(e.target.value)}
        />
        <div style={{ marginTop: '0.75rem' }}>
          <button className="button" onClick={handleSaveLicense}>
            Validate &amp; save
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
