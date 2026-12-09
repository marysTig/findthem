// Builds the combined official-site output into ./web-dist:
//   /            → the presentation + download page (../findthem-hero/dist)
//   /app/        → the AGENT FOX web app, built with base "/app/"
//
// Run the landing build first:  (cd ../findthem-hero && npm run build)

import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, rmSync } from 'node:fs'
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
console.log(`Official site ready in ${OUT}`)
