import { spawn } from 'node:child_process'
import path from 'node:path'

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

/** Optional: set APP_UPDATE_REPO=owner/repo (or full GitHub URL) when building for update checks */
function buildEnv() {
  const updateRepo = process.env.APP_UPDATE_REPO?.trim()
  if (!updateRepo) {
    return {}
  }
  return { APP_UPDATE_REPO: updateRepo }
}

async function main() {
  const code = await runTauri(args, buildEnv())
  process.exit(code)
}

main().catch((error) => {
  console.error(`\nError: ${error.message}`)
  process.exit(1)
})
