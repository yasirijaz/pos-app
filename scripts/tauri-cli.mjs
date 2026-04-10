import fs from 'node:fs'
import { spawn } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import dotenv from 'dotenv'
import './sync-version-from-package.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
dotenv.config({ path: path.join(__dirname, '..', '.env') })

const args = process.argv.slice(2)

function getTauriBin() {
  const binName = process.platform === 'win32' ? 'tauri.cmd' : 'tauri'
  return path.join(process.cwd(), 'node_modules', '.bin', binName)
}

function runTauri(tauriArgs, extraEnv = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(getTauriBin(), tauriArgs, {
      stdio: 'inherit',
      env: { ...process.env, ...extraEnv },
      shell: process.platform === 'win32',
    })
    child.on('error', reject)
    child.on('close', (code) => resolve(code ?? 1))
  })
}

/** Baked into release builds; override with APP_UPDATE_REPO=owner/repo or full GitHub URL */
const DEFAULT_UPDATE_REPO = 'https://github.com/yasirijaz/pos-app'

/** `APP_RELEASE_VERSION` is set in `src-tauri/build.rs` from `package.json` for every Cargo build */
function buildEnv(tauriArgs) {
  const isBuild = tauriArgs[0] === 'build'
  const updateRepo =
    process.env.APP_UPDATE_REPO?.trim() ||
    (isBuild ? DEFAULT_UPDATE_REPO : '')
  if (!updateRepo) {
    return {}
  }
  return { APP_UPDATE_REPO: updateRepo }
}

function signingEnvIfPresent() {
  const keyPath = path.join(__dirname, '..', '.tauri', 'pos.key')
  if (!fs.existsSync(keyPath)) {
    return {}
  }
  return {
    TAURI_PRIVATE_KEY: keyPath,
    TAURI_KEY_PASSWORD: process.env.TAURI_KEY_PASSWORD ?? 'local-dev-only',
  }
}

async function main() {
  const code = await runTauri(args, {
    ...signingEnvIfPresent(),
    ...buildEnv(args),
  })
  process.exit(code)
}

main().catch((error) => {
  console.error(`\nError: ${error.message}`)
  process.exit(1)
})
