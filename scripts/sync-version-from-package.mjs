/**
 * Single source of truth: root package.json "version".
 * Updates src-tauri/Cargo.toml and src-tauri/tauri.conf.json so bundlers and Cargo stay aligned.
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const pkgPath = path.join(root, 'package.json')
const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'))
const version = String(pkg.version ?? '').trim()
if (!version) {
  console.error('package.json must have a non-empty "version" field.')
  process.exit(1)
}

const cargoPath = path.join(root, 'src-tauri', 'Cargo.toml')
let cargo = fs.readFileSync(cargoPath, 'utf8')
if (!/^version = "/m.test(cargo)) {
  console.error('Could not find version line in Cargo.toml')
  process.exit(1)
}
cargo = cargo.replace(/^version = "[^"]*"/m, `version = "${version}"`)
fs.writeFileSync(cargoPath, cargo)

const tauriConfPath = path.join(root, 'src-tauri', 'tauri.conf.json')
const tauriConf = JSON.parse(fs.readFileSync(tauriConfPath, 'utf8'))
if (!tauriConf.package) {
  tauriConf.package = {}
}
tauriConf.package.version = version
fs.writeFileSync(tauriConfPath, JSON.stringify(tauriConf, null, 2) + '\n')

console.log(`Version synced from package.json: ${version}`)
