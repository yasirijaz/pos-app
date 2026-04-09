import { useEffect, useState } from 'react'
import { getLicenseInfo, LicenseInfo, saveLicenseKey } from '../api/license'
import { exportBackup, getSyncStatus, importBackup, setApiBaseUrl, syncNow, SyncStatus } from '../api/sync'

function LicensePage() {
  const [licenseKey, setLicenseKey] = useState('')
  const [apiUrl, setApiUrl] = useState('')
  const [backupPath, setBackupPath] = useState('')
  const [license, setLicense] = useState<LicenseInfo | null>(null)
  const [syncStatus, setSyncStatus] = useState<SyncStatus | null>(null)
  const [message, setMessage] = useState('')

  const refresh = () => {
    getLicenseInfo().then(setLicense).catch(() => setLicense(null))
    getSyncStatus().then(setSyncStatus).catch(() => setSyncStatus(null))
  }

  useEffect(() => {
    refresh()
  }, [])

  const handleSaveLicense = async () => {
    try {
      const data = await saveLicenseKey(licenseKey)
      setLicense(data)
      setMessage('License saved and validated.')
    } catch (error) {
      setMessage(String(error))
    }
  }

  const handleSaveApi = async () => {
    try {
      await setApiBaseUrl(apiUrl)
      setMessage('API base URL saved.')
    } catch (error) {
      setMessage(String(error))
    }
  }

  const handleSyncNow = async () => {
    try {
      await syncNow()
      setMessage('Sync completed.')
      refresh()
    } catch (error) {
      setMessage(String(error))
      refresh()
    }
  }

  const handleExport = async () => {
    try {
      await exportBackup(backupPath)
      setMessage('Backup exported.')
    } catch (error) {
      setMessage(String(error))
    }
  }

  const handleImport = async () => {
    try {
      await importBackup(backupPath)
      setMessage('Backup imported.')
      refresh()
    } catch (error) {
      setMessage(String(error))
    }
  }

  return (
    <div className="grid">
      <div>
        <h1 className="page-title">License & Sync</h1>
        <p className="page-subtitle">Configure license, cloud sync, and manual backup.</p>
      </div>

      {message ? <p className="pill info">{message}</p> : null}

      <div className="grid grid-2">
        <div className="card">
          <h3>License Key</h3>
          <input
            className="input"
            placeholder="Enter license key"
            value={licenseKey}
            onChange={(e) => setLicenseKey(e.target.value)}
          />
          <div style={{ marginTop: '0.75rem' }}>
            <button className="button" onClick={handleSaveLicense}>Validate & Save</button>
          </div>
          {license ? (
            <div className="list-item" style={{ marginTop: '0.8rem' }}>
              <div><strong>Plan:</strong> {license.plan_type}</div>
              <div><strong>Expiry:</strong> {license.expiry_date}</div>
            </div>
          ) : (
            <p className="muted" style={{ marginTop: '0.8rem' }}>No license saved yet.</p>
          )}
        </div>

        <div className="card">
          <h3>Sync Settings</h3>
          <input
            className="input"
            placeholder="API base URL (e.g. https://api.example.com)"
            value={apiUrl}
            onChange={(e) => setApiUrl(e.target.value)}
          />
          <div style={{ marginTop: '0.75rem', display: 'flex', gap: '0.6rem' }}>
            <button className="button secondary" style={{ width: 'auto' }} onClick={handleSaveApi}>Save API URL</button>
            <button className="button" style={{ width: 'auto' }} onClick={handleSyncNow}>Sync Now</button>
          </div>
          <div className="list-item" style={{ marginTop: '0.8rem' }}>
            <div><strong>Status:</strong> {syncStatus?.state || 'Offline'}</div>
            <div><strong>Last Synced:</strong> {syncStatus?.last_synced_at || 'Never'}</div>
            {!syncStatus?.can_sync ? <div className="muted">Sync disabled: {syncStatus?.reason || 'Unknown'}</div> : null}
          </div>
        </div>
      </div>

      <div className="card">
        <h3>Manual Backup</h3>
        <input
          className="input"
          placeholder="File path for export/import (.db)"
          value={backupPath}
          onChange={(e) => setBackupPath(e.target.value)}
        />
        <div style={{ marginTop: '0.75rem', display: 'flex', gap: '0.6rem' }}>
          <button className="button secondary" style={{ width: 'auto' }} onClick={handleExport}>Export DB</button>
          <button className="button" style={{ width: 'auto' }} onClick={handleImport}>Import DB</button>
        </div>
      </div>
    </div>
  )
}

export default LicensePage
