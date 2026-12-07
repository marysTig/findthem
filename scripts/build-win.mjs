#!/usr/bin/env node
/**
 * Windows build wrapper.
 *
 * electron-builder writes release/FindThem-Setup-<version>.exe by replacing the
 * previous file. On Windows that replacement fails with
 *   "Ce fichier est utilisé par une autre application" / EBUSY / EPERM
 * whenever something else still holds the old artifact (Windows Defender
 * scanning the 126 MB installer, an open Explorer window on release/, a
 * leftover FindThem.exe, a running upload…).
 *
 * This wrapper:
 *   1. moves the previous artifacts out of the way (release/archive/<stamp>/)
 *      before electron-builder starts, so it never has to replace a live file;
 *   2. retries the whole build when it still fails on a lock error, waiting for
 *      the scanner to release the file;
 *   3. if the lock never clears, prints exactly which files are held and which
 *      processes to close instead of leaving a raw EBUSY stack trace.
 *
 * Usage:
 *   node scripts/build-win.mjs                # same as: electron-builder --win nsis
 *   node scripts/build-win.mjs --dir          # same as: electron-builder --dir
 *   node scripts/build-win.mjs --dry-run      # only show what would be archived
 */
import { spawn } from 'node:child_process'
import { execSync } from 'node:child_process'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
} from 'node:fs'
import path from 'node:path'

const argv = process.argv.slice(2)
const dryRun = argv.includes('--dry-run')
const dirOnly = argv.includes('--dir')
const RELEASE_DIR = path.resolve('release')
const ARCHIVE_ROOT = path.join(RELEASE_DIR, 'archive')
const MAX_ATTEMPTS = 3
const KEEP_ARCHIVES = 2

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const log = (msg) => console.log(`[build-win] ${msg}`)

function isLockError(text) {
  return /EBUSY|EPERM|resource busy or locked|utilisé par une autre application|being used by another process/i.test(
    text || ''
  )
}

function setupArtifacts() {
  if (!existsSync(RELEASE_DIR)) return []
  return readdirSync(RELEASE_DIR)
    .filter((f) => /\.exe$|\.blockmap$|\.dmg$|^latest.*\.yml$|^builder-debug\.yml$/i.test(f))
    .map((f) => path.join(RELEASE_DIR, f))
}

function staleDirs() {
  if (!existsSync(RELEASE_DIR)) return []
  return readdirSync(RELEASE_DIR)
    .filter((f) => /^(win-unpacked|mac|linux-unpacked|\.icon-ico)$/i.test(f))
    .map((f) => path.join(RELEASE_DIR, f))
    .filter((p) => statSync(p).isDirectory())
}

/** Move (rename, falling back to copy+delete) a file into the archive folder. */
function archiveFile(file, stampDir) {
  const target = path.join(stampDir, path.basename(file))
  try {
    renameSync(file, target)
    return { ok: true, how: 'renamed' }
  } catch (err) {
    if (!isLockError(err.message)) throw err
    try {
      copyFileSync(file, target)
      rmSync(file, { force: true })
      return { ok: true, how: 'copied' }
    } catch (err2) {
      return { ok: false, err: err2 }
    }
  }
}

function pruneArchives() {
  if (!existsSync(ARCHIVE_ROOT)) return
  const stamps = readdirSync(ARCHIVE_ROOT)
    .map((d) => path.join(ARCHIVE_ROOT, d))
    .filter((p) => statSync(p).isDirectory())
    .sort()
  for (const old of stamps.slice(0, Math.max(0, stamps.length - KEEP_ARCHIVES))) {
    try {
      rmSync(old, { recursive: true, force: true })
    } catch {
      /* keep going: a stale archive never blocks a build */
    }
  }
}

function runningProcs() {
  if (process.platform !== 'win32') return []
  try {
    return execSync('tasklist /FO CSV /NH', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
      .split(/\r?\n/)
      .filter((l) => /findthem|electron|dwengine|msmpeng/i.test(l))
      .map((l) => l.split('","')[0].replace(/^"/, ''))
      .filter(Boolean)
  } catch {
    return []
  }
}

function explainLock(files) {
  console.error('')
  console.error('[build-win] Impossible de libérer ces fichiers :')
  for (const f of files) console.error(`  - ${path.relative(process.cwd(), f)}`)
  console.error('')
  console.error('[build-win] Windows (ou un antivirus) tient encore un handle dessus. À faire :')
  console.error('  1. Ferme FindThem s’il est lancé (icône près de l’horloge → Quitter).')
  console.error('  2. Ferme toute fenêtre de l’Explorateur ouverte sur le dossier release/.')
  console.error('  3. Attends la fin du scan antivirus (la barre de 126 Mo prend ~30 s) et relance.')
  console.error('  4. Si ça bloque toujours : Sécurité Windows → Protection contre les virus →')
  console.error('     Exclusions → ajouter le dossier du projet (ou du moins release/).')
  const procs = runningProcs()
  if (procs.length) console.error(`\n[build-win] Processus susceptibles de verrouiller : ${[...new Set(procs)].join(', ')}`)
  console.error('')
}

async function cleanRelease() {
  const files = setupArtifacts()
  const dirs = staleDirs()
  if (!files.length && !dirs.length) {
    log('release/ déjà propre.')
    return true
  }

  if (dryRun) {
    for (const f of files) log(`archiverait ${path.relative(process.cwd(), f)}`)
    for (const d of dirs) log(`supprimerait ${path.relative(process.cwd(), d)}`)
    return true
  }

  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
  const stampDir = path.join(ARCHIVE_ROOT, stamp)
  if (files.length) mkdirSync(stampDir, { recursive: true })

  let pending = files
  for (let attempt = 1; attempt <= 8 && pending.length; attempt++) {
    const still = []
    for (const f of pending) {
      const res = archiveFile(f, stampDir)
      if (res.ok) log(`archivé ${path.basename(f)} → release/archive/${stamp}/ (${res.how})`)
      else still.push(f)
    }
    pending = still
    if (pending.length) await sleep(1500)
  }
  if (pending.length) {
    explainLock(pending)
    return false
  }

  for (const d of dirs) {
    try {
      rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 })
      log(`supprimé ${path.relative(process.cwd(), d)}/`)
    } catch (err) {
      if (isLockError(err.message)) {
        explainLock([d])
        return false
      }
      log(`avertissement : ${path.relative(process.cwd(), d)}/ non supprimé (${err.code || err.message})`)
    }
  }

  pruneArchives()
  return true
}

function runBuilder() {
  const args = dirOnly ? ['--dir'] : ['--win', 'nsis']
  // Run the CLI through node itself: no shell, so no arg-quoting/escape issues.
  const cli = path.resolve('node_modules', 'electron-builder', 'out', 'cli', 'cli.js')
  log(`electron-builder ${args.join(' ')}`)
  return new Promise((resolve) => {
    let output = ''
    const child = spawn(process.execPath, [cli, ...args], {
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    const pipe = (stream, out) =>
      stream.on('data', (chunk) => {
        out.write(chunk)
        output += chunk.toString()
      })
    pipe(child.stdout, process.stdout)
    pipe(child.stderr, process.stderr)
    child.on('close', (code) => resolve({ code, output }))
    child.on('error', (err) => resolve({ code: 1, output: String(err) }))
  })
}

async function main() {
  const clean = await cleanRelease()
  if (!clean) process.exit(1)
  if (dryRun) {
    log('--dry-run : aucun build lancé.')
    return
  }

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    if (attempt > 1) {
      log(`tentative ${attempt}/${MAX_ATTEMPTS} — nouvelle tentative après verrou Windows…`)
      await sleep(5000)
      if (!(await cleanRelease())) process.exit(1)
    }
    const { code, output } = await runBuilder()
    if (code === 0) {
      const exe = setupArtifacts().find((f) => f.endsWith('.exe'))
      log(exe ? `OK → ${path.relative(process.cwd(), exe)}` : 'OK')
      return
    }
    if (!isLockError(output) || attempt === MAX_ATTEMPTS) {
      if (isLockError(output)) explainLock(setupArtifacts())
      process.exit(code || 1)
    }
  }
}

main().catch((err) => {
  console.error(`[build-win] échec : ${err.message}`)
  process.exit(1)
})
