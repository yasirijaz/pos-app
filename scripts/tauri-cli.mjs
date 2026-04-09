import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline/promises'
import { stdin as input, stdout as output } from 'node:process'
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

async function askBuildConfig() {
  const rl = createInterface({ input, output })
  try {
    output.write('\nBuild license configuration.\n')
    const staticLicenseKey = (await rl.question('Static license key for this build: ')).trim()
    const updateRepo = (await rl.question('GitHub repo for updates (owner/repo, optional): ')).trim()
    if (!staticLicenseKey) throw new Error('Static license key is required')
    return {
      APP_STATIC_LICENSE_KEY: staticLicenseKey,
      APP_UPDATE_REPO: updateRepo,
    }
  } finally {
    rl.close()
  }
}

async function main() {
  const isBuild = args[0] === 'build'
  const env = isBuild ? await askBuildConfig() : {}
  const code = await runTauri(args, env)
  process.exit(code)
}

main().catch((error) => {
  console.error(`\nError: ${error.message}`)
  process.exit(1)
})
