import { useEffect, useState } from 'react'
import { open, save } from '@tauri-apps/api/dialog'
import {
  googleDriveBackupNow,
  googleDriveConnect,
  googleDriveDisconnect,
  googleDriveGetStatus,
  onGoogleDriveOAuthResult,
} from '../api/gdrive'
import {
  exportBackup,
  exportBackupToFolder,
  getBackupDirectory,
  getSyncStatus,
  importBackup,
  setBackupDirectory,
  SyncStatus,
} from '../api/sync'

function BackupsPage() {
  const [backupDir, setBackupDir] = useState('')
  const [syncStatus, setSyncStatus] = useState<SyncStatus | null>(null)
  const [gdriveConnected, setGdriveConnected] = useState(false)
  const [message, setMessage] = useState('')

  const refresh = () => {
    getSyncStatus().then(setSyncStatus).catch(() => setSyncStatus(null))
    getBackupDirectory().then(setBackupDir).catch(() => setBackupDir(''))
    googleDriveGetStatus()
      .then((s) => setGdriveConnected(s.connected))
      .catch(() => setGdriveConnected(false))
  }

  useEffect(() => {
    refresh()
  }, [])

  useEffect(() => {
    let unlisten: (() => void) | undefined
    void onGoogleDriveOAuthResult((r) => {
      if (r.ok) {
        void googleDriveGetStatus().then((s) => setGdriveConnected(s.connected))
        setMessage('Google Drive connected. You can upload backups.')
      } else {
        setMessage(r.error ?? 'Google sign-in failed.')
      }
    }).then((fn) => {
      unlisten = fn
    })
    return () => {
      unlisten?.()
    }
  }, [])

  const handleChooseBackupFolder = async () => {
    try {
      const selected = await open({
        title: 'Choose default backup folder',
        directory: true,
        multiple: false,
      })
      if (selected === null) {
        return
      }
      const dir = Array.isArray(selected) ? selected[0] : selected
      if (!dir) {
        return
      }
      await setBackupDirectory(dir)
      setBackupDir(dir)
      setMessage('Backup folder saved.')
    } catch (error) {
      setMessage(String(error))
    }
  }

  const handleExportToFolder = async () => {
    try {
      const path = await exportBackupToFolder()
      setMessage(`Backup saved: ${path}`)
    } catch (error) {
      setMessage(String(error))
    }
  }

  const handleExportPickFile = async () => {
    try {
      const path = await save({
        title: 'Save database backup',
        defaultPath: 'pos-backup.db',
        filters: [{ name: 'SQLite database', extensions: ['db'] }],
      })
      if (path === null || path === '') {
        return
      }
      await exportBackup(path)
      setMessage(`Backup saved: ${path}`)
    } catch (error) {
      setMessage(String(error))
    }
  }

  const handleGdriveConnect = async () => {
    try {
      setMessage('Opening browser — complete sign-in there; this window stays responsive.')
      await googleDriveConnect()
    } catch (error) {
      setMessage(String(error))
    }
  }

  const handleGdriveDisconnect = async () => {
    try {
      await googleDriveDisconnect()
      setGdriveConnected(false)
      setMessage('Google Drive disconnected.')
    } catch (error) {
      setMessage(String(error))
    }
  }

  const handleGdriveBackup = async () => {
    try {
      setMessage('Uploading backup…')
      const msg = await googleDriveBackupNow()
      setMessage(msg)
    } catch (error) {
      setMessage(String(error))
    }
  }

  const handleImport = async () => {
    try {
      const picked = await open({
        title: 'Select backup database to restore',
        multiple: false,
        filters: [{ name: 'SQLite database', extensions: ['db'] }],
      })
      if (picked === null) {
        return
      }
      const source = Array.isArray(picked) ? picked[0] : picked
      if (!source) {
        return
      }
      await importBackup(source)
      setMessage('Database restored from backup. If anything looks wrong, restart the app.')
      refresh()
    } catch (error) {
      setMessage(String(error))
    }
  }

  return (
    <div className="grid">
      <div>
        <h1 className="page-title">Backups</h1>
        <p className="page-subtitle">
          Back up your database to a folder you choose, or pick a file when exporting.
        </p>
      </div>

      {message ? <p className="pill info">{message}</p> : null}

      <div className="card">
        <h3>Cloud sync</h3>
        <p className="muted" style={{ marginBottom: '0.6rem' }}>
          Cloud sync is turned off. Only license verification uses the network.
        </p>
        <div className="list-item">
          <div>
            <strong>Status:</strong> {syncStatus?.state || '—'}
          </div>
          {syncStatus?.reason ? (
            <div className="muted">{syncStatus.reason}</div>
          ) : null}
        </div>
      </div>

      <div className="card">
        <h3>Database backup</h3>
        <p className="muted" style={{ marginBottom: '0.75rem' }}>
          Your data file lives under your application data folder. Use the buttons below to copy it safely.
        </p>
        <label className="form-label">Default backup folder</label>
        <input
          className="input"
          readOnly
          placeholder="Not set — click Choose folder"
          value={backupDir}
        />
        <div style={{ marginTop: '0.75rem', display: 'flex', flexWrap: 'wrap', gap: '0.6rem' }}>
          <button className="button secondary" style={{ width: 'auto' }} onClick={handleChooseBackupFolder}>
            Choose folder
          </button>
          <button className="button" style={{ width: 'auto' }} onClick={handleExportToFolder}>
            Export to default folder
          </button>
          <button className="button secondary" style={{ width: 'auto' }} onClick={handleExportPickFile}>
            Export to file…
          </button>
          <button className="button" style={{ width: 'auto' }} onClick={handleImport}>
            Import from backup…
          </button>
        </div>

        <h3 style={{ marginTop: '1.25rem' }}>Google Drive (optional)</h3>
        <p className="muted" style={{ marginBottom: '0.6rem' }}>
          Sign in with your Google account once. Tokens are stored locally. Use a <strong>Web application</strong>{' '}
          OAuth client in Google Cloud → Credentials.
        </p>
        <div className="list-item" style={{ marginBottom: '0.6rem' }}>
          <strong>Drive:</strong> {gdriveConnected ? 'Connected' : 'Not connected'}
          {gdriveConnected ? (
            <div className="muted" style={{ marginTop: '0.35rem' }}>
              Backups are uploaded into a folder named <strong>POS backups</strong> on your Google Drive.
            </div>
          ) : null}
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.6rem' }}>
          {!gdriveConnected ? (
            <button className="button secondary" style={{ width: 'auto' }} onClick={handleGdriveConnect}>
              Connect Google Drive
            </button>
          ) : (
            <>
              <button className="button" style={{ width: 'auto' }} onClick={handleGdriveBackup}>
                Backup to Google Drive
              </button>
              <button className="button secondary" style={{ width: 'auto' }} onClick={handleGdriveDisconnect}>
                Disconnect
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  )
}

export default BackupsPage
