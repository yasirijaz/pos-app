import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import dotenv from 'dotenv'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
dotenv.config({ path: path.join(__dirname, '..', '.env') })

const root = process.cwd()

function run(cmd, args, useShell = false, extraEnv = {}) {
  const r = spawnSync(cmd, args, {
    stdio: 'inherit',
    shell: useShell,
    cwd: root,
    env: { ...process.env, ...extraEnv },
  })
  return r.status ?? 1
}

/** Required for signed updater bundles (.nsis.zip + .sig). See .tauri/pos.key.pub in tauri.conf.json */
function loadTauriSigningEnv() {
  const keyPath = path.join(root, '.tauri', 'pos.key')
  if (!fs.existsSync(keyPath)) {
    console.error(
      '\nMissing .tauri/pos.key — generate with:\n' +
        '  npx @tauri-apps/cli signer generate -w .tauri/pos.key --ci -p YOUR_PASSWORD\n' +
        'Then paste the public key from .tauri/pos.key.pub into src-tauri/tauri.conf.json → tauri.updater.pubkey\n',
    )
    process.exit(1)
  }
  return {
    TAURI_PRIVATE_KEY: keyPath,
    TAURI_KEY_PASSWORD: process.env.TAURI_KEY_PASSWORD ?? 'local-dev-only',
  }
}

/**
 * Tauri updater expects latest.json + NSIS .zip (not raw .exe) on the release.
 * @returns {string} path to written latest.json
 */
function writeUpdaterManifest(repo, version, nsisZipFile) {
  const nsisDir = path.dirname(nsisZipFile)
  const baseName = path.basename(nsisZipFile)
  const sigFile = path.join(nsisDir, `${baseName}.sig`)
  if (!fs.existsSync(sigFile)) {
    console.error(`Missing signature file: ${sigFile} (build with TAURI_PRIVATE_KEY set)`)
    process.exit(1)
  }
  const signature = fs.readFileSync(sigFile, 'utf8').trim()
  const tag = `v${version}`
  const url = `https://github.com/${repo}/releases/download/${encodeURIComponent(tag)}/${baseName}`
  const manifest = {
    version,
    notes: `pos ${tag}`,
    pub_date: new Date().toISOString(),
    platforms: {
      'windows-x86_64': {
        signature,
        url,
      },
    },
  }
  const outDir = path.join(root, 'releases')
  fs.mkdirSync(outDir, { recursive: true })
  const outPath = path.join(outDir, 'latest.json')
  fs.writeFileSync(outPath, JSON.stringify(manifest, null, 2) + '\n')
  console.log(`\nUpdater manifest: ${path.relative(root, outPath)}`)
  return outPath
}

/** @returns {string | null} `owner/repo` from package.json repository.url */
function repoFromPackageJson() {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))
    const url = pkg.repository?.url
    if (!url || typeof url !== 'string') {
      return null
    }
    const m = url.trim().match(/github\.com[:/]([^/]+)\/([^/.]+)/)
    return m ? `${m[1]}/${m[2]}` : null
  } catch {
    return null
  }
}

/**
 * Release target: GITHUB_REPOSITORY env, then package.json `repository.url`,
 * then `git remote get-url origin`. Use package.json so releases go to pos-app
 * even when origin still points at another fork.
 */
function resolveGithubRepo() {
  const fromEnv = process.env.GITHUB_REPOSITORY?.trim()
  if (fromEnv && fromEnv.includes('/')) {
    return fromEnv.replace(/^\/+|\/+$/g, '')
  }
  const fromPkg = repoFromPackageJson()
  if (fromPkg) {
    return fromPkg
  }
  const r = spawnSync('git', ['remote', 'get-url', 'origin'], {
    encoding: 'utf8',
    cwd: root,
  })
  if (r.status !== 0 || !r.stdout) {
    return null
  }
  const url = r.stdout.trim()
  const m = url.match(/github\.com[:/]([^/]+)\/([^/.]+)/)
  if (m) {
    return `${m[1]}/${m[2]}`
  }
  return null
}

function releaseRemoteUrl(ownerRepo) {
  const [owner, name] = ownerRepo.split('/')
  if (!owner || !name) {
    return null
  }
  return `https://github.com/${owner}/${name}.git`
}

function tagExists(tag) {
  const r = spawnSync('git', ['rev-parse', tag], { cwd: root, stdio: 'pipe' })
  return r.status === 0
}

function main() {
  const signingEnv = loadTauriSigningEnv()
  if (
    run('npm', ['run', 'tauri', 'build'], process.platform === 'win32', signingEnv) !== 0
  ) {
    process.exit(1)
  }

  const ghVersion = spawnSync('gh', ['--version'], { stdio: 'pipe', cwd: root })
  if (ghVersion.status !== 0) {
    console.error(
      '\nInstall GitHub CLI: https://cli.github.com/\nThen run: gh auth login',
    )
    process.exit(1)
  }

  if (run('gh', ['auth', 'status']) !== 0) {
    process.exit(1)
  }

  const repo = resolveGithubRepo()
  if (!repo) {
    console.error(
      '\nCould not detect GitHub repo from `git remote origin`.\n' +
        'Set environment variable GITHUB_REPOSITORY=owner/repo (e.g. myuser/pos).',
    )
    process.exit(1)
  }

  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))
  const version = pkg.version
  const tag = `v${version}`

  const msiDir = path.join(root, 'src-tauri', 'target', 'release', 'bundle', 'msi')
  if (!fs.existsSync(msiDir)) {
    console.error(`\nError: MSI folder not found: ${msiDir}`)
    process.exit(1)
  }

  const msis = fs.readdirSync(msiDir).filter((f) => f.endsWith('.msi'))
  if (msis.length === 0) {
    console.error(`\nError: No .msi file in ${msiDir}`)
    process.exit(1)
  }

  const sorted = [...msis].sort()
  const src = path.join(msiDir, sorted[sorted.length - 1])
  const outDir = path.join(root, 'releases')
  fs.mkdirSync(outDir, { recursive: true })
  const dest = path.join(outDir, `pos-${version}-x64.msi`)
  fs.copyFileSync(src, dest)
  console.log(`\nInstaller ready: ${path.relative(root, dest)}`)

  const nsisDir = path.join(root, 'src-tauri', 'target', 'release', 'bundle', 'nsis')
  const nsisZips = fs.existsSync(nsisDir)
    ? fs.readdirSync(nsisDir).filter((f) => f.endsWith('.nsis.zip'))
    : []
  let latestJsonPath = null
  if (nsisZips.length > 0) {
    const sortedNsis = [...nsisZips].sort()
    const nsisZip = path.join(nsisDir, sortedNsis[sortedNsis.length - 1])
    latestJsonPath = writeUpdaterManifest(repo, version, nsisZip)
  } else {
    console.warn(
      '\nNo NSIS update bundle (*.nsis.zip) found — auto-update will not work until you build with signing and upload latest.json.',
    )
  }

  const gitCheck = spawnSync('git', ['rev-parse', '--is-inside-work-tree'], {
    cwd: root,
    stdio: 'pipe',
  })
  if (gitCheck.status !== 0) {
    console.error('\nNot a git repository.')
    process.exit(1)
  }

  if (!tagExists(tag)) {
    if (run('git', ['tag', '-a', tag, '-m', `Release ${tag}`]) !== 0) {
      process.exit(1)
    }
  } else {
    console.log(`\nTag ${tag} already exists locally; using it.`)
  }

  const pushUrl = releaseRemoteUrl(repo)
  if (!pushUrl) {
    console.error('\nInvalid repo slug for push.')
    process.exit(1)
  }
  console.log(`\nPushing tag ${tag} to ${repo} ...`)
  if (run('git', ['push', pushUrl, tag]) !== 0) {
    console.error(
      `\nFailed to push tag ${tag} to ${repo}. Ensure the repo exists, you have push access, and the default branch has been pushed at least once if the repo was empty.`,
    )
    process.exit(1)
  }

  const assetPaths = [path.resolve(dest)]
  if (latestJsonPath && fs.existsSync(latestJsonPath)) {
    assetPaths.push(path.resolve(latestJsonPath))
  }
  const nsisDirForUpload = path.join(root, 'src-tauri', 'target', 'release', 'bundle', 'nsis')
  if (fs.existsSync(nsisDirForUpload)) {
    for (const f of fs.readdirSync(nsisDirForUpload)) {
      if (f.endsWith('.nsis.zip') || f.endsWith('.nsis.zip.sig')) {
        assetPaths.push(path.join(nsisDirForUpload, f))
      }
    }
  }

  const createArgs = ['release', 'create', tag, ...assetPaths, '--repo', repo, '--title', `pos ${tag}`, '--generate-notes']

  let code = run('gh', createArgs)
  if (code !== 0) {
    console.log('\nTrying upload (release may already exist)...')
    for (const p of assetPaths) {
      code = run('gh', ['release', 'upload', tag, p, '--clobber', '--repo', repo])
      if (code !== 0) {
        break
      }
    }
  }

  if (code !== 0) {
    process.exit(1)
  }

  console.log(`\nDone: https://github.com/${repo}/releases/tag/${encodeURIComponent(tag)}`)
}

main()
