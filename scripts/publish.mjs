import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const root = process.cwd()

function run(cmd, args, useShell = false) {
  const r = spawnSync(cmd, args, {
    stdio: 'inherit',
    shell: useShell,
    cwd: root,
  })
  return r.status ?? 1
}

/** @returns {string | null} `owner/repo` for github.com remotes, or from GITHUB_REPOSITORY */
function resolveGithubRepo() {
  const fromEnv = process.env.GITHUB_REPOSITORY?.trim()
  if (fromEnv && fromEnv.includes('/')) {
    return fromEnv.replace(/^\/+|\/+$/g, '')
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

function tagExists(tag) {
  const r = spawnSync('git', ['rev-parse', tag], { cwd: root, stdio: 'pipe' })
  return r.status === 0
}

function main() {
  if (run('npm', ['run', 'tauri', 'build'], process.platform === 'win32') !== 0) {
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

  if (run('git', ['push', 'origin', tag]) !== 0) {
    console.error(
      `\nFailed to push tag ${tag}. If it already exists on the server with a different commit, delete or fix the tag on GitHub, then retry.`,
    )
    process.exit(1)
  }

  const assetPath = path.resolve(dest)

  const createArgs = [
    'release',
    'create',
    tag,
    assetPath,
    '--repo',
    repo,
    '--title',
    `pos ${tag}`,
    '--generate-notes',
  ]

  let code = run('gh', createArgs)
  if (code !== 0) {
    console.log('\nTrying upload (release may already exist)...')
    code = run('gh', [
      'release',
      'upload',
      tag,
      assetPath,
      '--clobber',
      '--repo',
      repo,
    ])
  }

  if (code !== 0) {
    process.exit(1)
  }

  console.log(`\nDone: https://github.com/${repo}/releases/tag/${encodeURIComponent(tag)}`)
}

main()
