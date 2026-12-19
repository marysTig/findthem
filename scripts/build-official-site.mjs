// Builds the combined official-site output into ./web-dist:
//   /            → the presentation + download page (../findthem-hero/dist)
//   /app/        → the AGENT FOX web app, built with base "/app/"
//
// Run the landing build first:  (cd ../findthem-hero && npm run build)

import { execFileSync } from 'node:child_process'
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const LANDING = join(ROOT, '..', 'findthem-hero', 'dist')
const APP = join(ROOT, 'dist-web')
const OUT = join(ROOT, 'web-dist')

if (!existsSync(join(LANDING, 'index.html'))) {
  throw new Error('Landing build missing. Run: (cd ../findthem-hero && npm run build)')
}

console.log('Building the web app with base /app/…')
execFileSync('npx', ['vite', 'build', '--base=/app/', '--outDir', 'dist-web'], {
  cwd: ROOT,
  stdio: 'inherit',
  shell: process.platform === 'win32',
})

rmSync(OUT, { recursive: true, force: true })
cpSync(LANDING, OUT, { recursive: true })
cpSync(APP, join(OUT, 'app'), { recursive: true })

// The app keeps its public routes at the site root (/login, /signup…). Static
// hosting answers a directory with its index.html, so each route gets a copy of
// the app shell. Without them a refresh or an email link shows the landing page.
for (const route of ['login', 'signup', 'forgot', 'reset', 'pricing']) {
  mkdirSync(join(OUT, route), { recursive: true })
  copyFileSync(join(APP, 'index.html'), join(OUT, route, 'index.html'))
}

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
