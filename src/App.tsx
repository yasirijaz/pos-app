import { BrowserRouter as Router, Link, Outlet, Routes, Route, useLocation } from 'react-router-dom'
import { useCallback, useEffect, useRef, useState } from 'react'
import appLogo from '../src-tauri/icons/logo.png'
import Dashboard from './pages/Dashboard'
import Products from './pages/Products'
import AddSale from './pages/AddSale'
import VehicleHistory from './pages/VehicleHistory'
import Sales from './pages/Sales'
import LicensePage from './pages/License'
import Backups from './pages/Backups'
import Brands from './pages/Brands'
import Profile from './pages/Profile'
import { getSyncStatus, SyncStatus } from './api/sync'
import AuthPage from './pages/AuthPage'
import { AuthState, getAuthState, logout, periodicLicenseCheck } from './api/auth'
import { checkUpdate, installUpdate } from '@tauri-apps/api/updater'
import { relaunch } from '@tauri-apps/api/process'
import { checkForUpdates, getAppVersion, type UpdateStatus } from './api/update'

type UpdateCheckState = {
  version: string
  status?: UpdateStatus
  error?: string
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms)
    promise
      .then((value) => {
        clearTimeout(timer)
        resolve(value)
      })
      .catch((error) => {
        clearTimeout(timer)
        reject(error)
      })
  })
}

/** First check shortly after login so the UI can paint; then repeat on this interval. */
const UPDATE_CHECK_INITIAL_DELAY_MS = 2500
const UPDATE_CHECK_INTERVAL_MS = 4 * 60 * 60 * 1000

/** ~twice per day: re-validate license + device binding with your API */
const LICENSE_CHECK_INITIAL_DELAY_MS = 5000
const LICENSE_CHECK_INTERVAL_MS = 12

function AppLayout({
  businessName,
  onLogout,
  onAuthRefresh,
}: {
  businessName: string
  onLogout: () => void
  onAuthRefresh: () => Promise<void>
}) {
  const location = useLocation()
  const [syncStatus, setSyncStatus] = useState<SyncStatus | null>(null)
  const [checkingUpdates, setCheckingUpdates] = useState(false)
  const [updateCheck, setUpdateCheck] = useState<UpdateCheckState | null>(null)
  const [downloadUrl, setDownloadUrl] = useState<string | null>(null)
  const [installingUpdate, setInstallingUpdate] = useState(false)
  const [updateInstallMsg, setUpdateInstallMsg] = useState('')
  const updateCheckInFlight = useRef(false)
  const currentTitle =
    location.pathname === '/'
      ? 'Dashboard'
      : location.pathname === '/products'
      ? 'Products'
      : location.pathname === '/sales'
      ? 'Sales'
      : location.pathname === '/brands'
      ? 'Brands'
      : location.pathname === '/backups'
      ? 'Backups'
      : location.pathname === '/license'
      ? 'License'
      : location.pathname === '/profile'
      ? 'Profile'
      : location.pathname === '/add-sale'
      ? 'Add Sale'
      : 'Vehicle History'

  const navItems = [
    { to: '/', label: 'Dashboard' },
    { to: '/products', label: 'Products' },
    { to: '/brands', label: 'Brands' },
    { to: '/sales', label: 'Sales' },
    { to: '/profile', label: 'Profile' },
    { to: '/vehicle-history', label: 'Vehicle History' },
    { to: '/backups', label: 'Backups' },
    { to: '/license', label: 'License' },
  ]

  useEffect(() => {
    const load = () => getSyncStatus().then(setSyncStatus).catch(() => setSyncStatus(null))
    load()
    const id = setInterval(load, 30000)
    return () => clearInterval(id)
  }, [])

  const syncText = syncStatus
    ? syncStatus.state === 'Syncing...'
      ? 'Syncing...'
      : syncStatus.last_synced_at
      ? `Last synced: ${new Date(syncStatus.last_synced_at).toLocaleTimeString()}`
      : 'Offline'
    : 'Offline'

  const runUpdateCheck = useCallback(async (mode: 'interactive' | 'background' = 'interactive') => {
    if (updateCheckInFlight.current) return
    updateCheckInFlight.current = true
    const interactive = mode === 'interactive'
    if (interactive) {
      setCheckingUpdates(true)
      setUpdateCheck(null)
      setDownloadUrl(null)
      setUpdateInstallMsg('')
    }
    let version = ''
    try {
      version = await withTimeout(getAppVersion(), 4000, 'Version read')
      if (interactive) {
        setUpdateCheck({ version })
      } else {
        setUpdateCheck((prev) => ({ ...prev, version }))
      }
      try {
        const status = await withTimeout(checkForUpdates(), 8000, 'GitHub update check')
        setUpdateCheck({ version, status })
        setDownloadUrl(
          status.has_update && status.release_url ? status.release_url : null,
        )
      } catch (apiError) {
        // Fallback: use Tauri's signed updater check if GitHub API is blocked.
        const fallback = await withTimeout(checkUpdate(), 8000, 'Signed update check')
        const status: UpdateStatus = {
          enabled: true,
          current_version: version,
          latest_version: fallback.manifest?.version ?? null,
          has_update: fallback.shouldUpdate,
          release_url: null,
          message: fallback.shouldUpdate
            ? `Update available${fallback.manifest?.version ? `: v${fallback.manifest.version}` : ''} (signed updater).`
            : 'No update available (signed updater).',
        }
        setUpdateCheck({ version, status })
        if (interactive) {
          setUpdateInstallMsg(
            `GitHub API check failed (${String(apiError)}). Used signed updater fallback instead.`,
          )
        }
      }
    } catch (error) {
      if (!version) {
        try {
          version = await withTimeout(getAppVersion(), 4000, 'Version read')
        } catch {
          version = ''
        }
      }
      if (interactive) {
        setUpdateCheck({ version, error: String(error) })
      } else {
        console.warn('Background update check failed:', error)
      }
    } finally {
      updateCheckInFlight.current = false
      if (interactive) {
        setCheckingUpdates(false)
      }
    }
  }, [])

  const handleCheckUpdates = () => {
    void runUpdateCheck('interactive')
  }

  useEffect(() => {
    const initial = window.setTimeout(() => {
      void runUpdateCheck('background')
    }, UPDATE_CHECK_INITIAL_DELAY_MS)
    const interval = window.setInterval(() => {
      void runUpdateCheck('background')
    }, UPDATE_CHECK_INTERVAL_MS)
    return () => {
      window.clearTimeout(initial)
      window.clearInterval(interval)
    }
  }, [runUpdateCheck])

  const runLicenseCheck = useCallback(async () => {
    try {
      await withTimeout(periodicLicenseCheck(), 25000, 'License verification')
    } catch (e) {
      console.warn('License check failed:', e)
      await onAuthRefresh()
    }
  }, [onAuthRefresh])

  useEffect(() => {
    const initial = window.setTimeout(() => {
      void runLicenseCheck()
    }, LICENSE_CHECK_INITIAL_DELAY_MS)
    const interval = window.setInterval(() => {
      void runLicenseCheck()
    }, LICENSE_CHECK_INTERVAL_MS)
    return () => {
      window.clearTimeout(initial)
      window.clearInterval(interval)
    }
  }, [runLicenseCheck])

  const handleOpenReleasePage = () => {
    if (downloadUrl) {
      window.open(downloadUrl, '_blank')
    }
  }

  /** Uses Tauri’s signed updater (latest.json + .zip.sig on GitHub), not the browser. */
  const handleInstallUpdate = async () => {
    setUpdateInstallMsg('')
    setInstallingUpdate(true)
    try {
      const { shouldUpdate } = await checkUpdate()
      if (!shouldUpdate) {
        setUpdateInstallMsg(
          'No signed update is published for this build. Upload latest.json and the NSIS update bundle to the GitHub release, or open the release page to install manually.',
        )
        return
      }
      await installUpdate()
      await relaunch()
    } catch (e) {
      setUpdateInstallMsg(
        `${String(e)} — You can still open the release page and run the installer manually.`,
      )
    } finally {
      setInstallingUpdate(false)
    }
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand-wrap">
          <img src={appLogo} alt="Business logo" className="brand-logo" />
          <div className="brand">{businessName || 'POS Pro'}</div>
        </div>
        <p className="brand-sub">Fast retail operations</p>
        <nav className="nav-links">
          {navItems.map((item) => (
            <Link
              key={item.to}
              to={item.to}
              className={location.pathname === item.to ? 'nav-link active' : 'nav-link'}
            >
              {item.label}
            </Link>
          ))}
        </nav>
      </aside>
      <main className="main-content">
        <header className="topbar">
          <div>
            <h2 className="topbar-title">{currentTitle}</h2>
            <p className="topbar-subtitle">Modern POS workspace</p>
          </div>
          <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
            <button
              className="button secondary"
              style={{ width: 'auto' }}
              onClick={handleCheckUpdates}
              disabled={checkingUpdates}
            >
              {checkingUpdates ? 'Checking...' : 'Check Updates'}
            </button>
            <div className="topbar-badge">{syncText}</div>
            <button className="button secondary" style={{ width: 'auto' }} onClick={onLogout}>Logout</button>
          </div>
        </header>
        {updateCheck ? (
          <div
            style={{
              marginBottom: '0.8rem',
              display: 'flex',
              flexWrap: 'wrap',
              gap: '0.5rem',
              alignItems: 'center',
            }}
          >
            {updateCheck.version ? (
              <span className="pill muted">This app: v{updateCheck.version}</span>
            ) : null}
            {checkingUpdates && !updateCheck.status && !updateCheck.error ? (
              <span className="pill muted">Checking for updates…</span>
            ) : null}
            {updateCheck.status?.latest_version ? (
              <span className="pill muted">
                Latest release: v{updateCheck.status.latest_version}
              </span>
            ) : null}
            {updateCheck.status ? (
              <span className="pill info">{updateCheck.status.message}</span>
            ) : null}
            {updateCheck.error ? (
              <span className="pill danger">{updateCheck.error}</span>
            ) : null}
            {updateInstallMsg ? (
              <span className="pill danger" style={{ maxWidth: '100%' }}>
                {updateInstallMsg}
              </span>
            ) : null}
            {updateCheck.status?.has_update ? (
              <button
                type="button"
                className="button"
                style={{ width: 'auto', padding: '0.45rem 0.85rem', fontSize: '0.82rem' }}
                onClick={handleInstallUpdate}
                disabled={installingUpdate}
              >
                {installingUpdate ? 'Installing update…' : 'Install update & restart'}
              </button>
            ) : null}
            {downloadUrl ? (
              <button
                type="button"
                className="button secondary"
                style={{ width: 'auto', padding: '0.45rem 0.85rem', fontSize: '0.82rem' }}
                onClick={handleOpenReleasePage}
              >
                Open release page (manual)
              </button>
            ) : null}
          </div>
        ) : null}
        <Outlet />
      </main>
    </div>
  )
}

function App() {
  const [authState, setAuthState] = useState<AuthState | null>(null)

  const loadAuthState = useCallback(async () => {
    try {
      const state = await getAuthState()
      setAuthState(state)
    } catch {
      setAuthState(null)
    }
  }, [])

  useEffect(() => {
    loadAuthState()
  }, [])

  const handleLogout = async () => {
    await logout()
    await loadAuthState()
  }

  if (!authState) {
    return <div className="card">Loading...</div>
  }

  if (!authState.is_logged_in) {
    return <AuthPage authState={authState} onAuthed={loadAuthState} />
  }

  return (
    <Router>
      <Routes>
        <Route
          element={
            <AppLayout
              businessName={authState.business_name}
              onLogout={handleLogout}
              onAuthRefresh={loadAuthState}
            />
          }
        >
          <Route path="/" element={<Dashboard />} />
          <Route path="/products" element={<Products />} />
          <Route path="/brands" element={<Brands />} />
          <Route path="/sales" element={<Sales />} />
          <Route path="/license" element={<LicensePage />} />
          <Route path="/backups" element={<Backups />} />
          <Route path="/profile" element={<Profile />} />
          <Route path="/add-sale" element={<AddSale />} />
          <Route path="/vehicle-history" element={<VehicleHistory />} />
        </Route>
      </Routes>
    </Router>
  )
}

export default App