// Builds the official-site output into ./web-dist:
//   /            → the AGENT FOX web app (dashboard), login required
//   /login,/signup,/app/... → same single-page app
//
// The app is built with base "/" so its assets work from the site root.

import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const APP = join(ROOT, 'dist-web')
const OUT = join(ROOT, 'web-dist')

console.log('Building the web app with base /…')
execFileSync('npx', ['vite', 'build', '--base=/', '--outDir', 'dist-web'], {
  cwd: ROOT,
  stdio: 'inherit',
  shell: process.platform === 'win32',
})

rmSync(OUT, { recursive: true, force: true })
cpSync(APP, OUT, { recursive: true })

// The desktop app reads /downloads/version.json to find the current release.
// The version comes from package.json, so an update is a version bump plus a build.
const { version } = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'))
const installer = `AGENT FOX-Setup-${version}.exe`
const date = new Date().toISOString().slice(0, 10)
mkdirSync(join(OUT, 'downloads'), { recursive: true })
writeFileSync(
  join(OUT, 'downloads', 'version.json'),
  `${JSON.stringify({ version, date, file: installer, url: `/downloads/${installer}` }, null, 2)}\n`,
)
console.log(`Version file: ${version} → /downloads/${installer}`)

console.log(`Official site ready in ${OUT}`)
