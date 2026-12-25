import { createHash, createPublicKey, verify } from 'node:crypto'
import { app, BrowserWindow, Menu, ipcMain, safeStorage, shell } from 'electron'
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const ROOT = join(__dirname, '..')
const OFFICIAL_ORIGIN = 'https://agent-fox-web-tw41ao.freebuff.site'
const isDev = process.argv.includes('--dev')
const selfTest = process.argv.includes('--self-test')
const argValue = (name) => {
  const hit = process.argv.find((arg) => arg === name || arg.startsWith(`${name}=`))
  if (!hit) return null
  if (hit.includes('=')) return hit.slice(hit.indexOf('=') + 1)
  return process.argv[process.argv.indexOf(hit) + 1] || null
}
const screenshotDir = argValue('--screenshot-dir')

// Development keys (Google Places) can live in .env next to the app.
// The packaged app does not ship that file; it reads the OS user settings.
function loadDotEnv() {
  const candidates = [join(ROOT, '.env'), join(process.resourcesPath || '', '.env')]
  for (const candidate of candidates) {
    let text = ''
    try {
      text = readFileSync(candidate, 'utf8')
    } catch {
      continue
    }
    for (const line of text.split(/\r?\n/)) {
      const match = line.match(/^\s*([A-Za-z0-9_]+)\s*=\s*(.*?)\s*$/)
      if (!match) continue
      if (process.env[match[1]]) continue
      process.env[match[1]] = match[2].replace(/^["']|["']$/g, '')
    }
  }
}

loadDotEnv()

app.disableHardwareAcceleration()
app.setAppUserModelId('com.findthem.desktop')
app.setName('AGENT FOX')

const settingsPath = () => join(app.getPath('userData'), 'settings.json')

function readSettings() {
  try {
    return JSON.parse(readFileSync(settingsPath(), 'utf8'))
  } catch {
    return {}
  }
}

function writeSettings(patch) {
  const next = { ...readSettings(), ...patch }
  mkdirSync(dirname(settingsPath()), { recursive: true })
  writeFileSync(settingsPath(), JSON.stringify(next, null, 2), { mode: 0o600 })
  return next
}

// The Google Places key belongs to the user of this computer. It is saved
// encrypted with the OS keychain (DPAPI / Keychain) inside settings.json.
function readPlacesKey() {
  const stored = readSettings().googlePlacesKey
  if (!stored) return ''
  if (typeof stored === 'string') return stored
  if (stored.cipher) {
    try {
      return safeStorage.decryptString(Buffer.from(stored.cipher, 'base64'))
    } catch {
      return ''
    }
  }
  return stored.plain || ''
}

function writePlacesKey(value) {
  const settings = readSettings()
  if (!value) {
    delete settings.googlePlacesKey
  } else {
    settings.googlePlacesKey = safeStorage.isEncryptionAvailable()
      ? { cipher: safeStorage.encryptString(value).toString('base64') }
      : { plain: value }
  }
  mkdirSync(dirname(settingsPath()), { recursive: true })
  writeFileSync(settingsPath(), JSON.stringify(settings, null, 2), { mode: 0o600 })
}

/** The key in use: the environment first (development), then the saved key. */
const placesKey = () => String(process.env.GOOGLE_PLACES_API_KEY || readPlacesKey() || '').trim()

function bundledApiBase() {
  const candidates = [join(process.resourcesPath || '', 'config.json'), join(ROOT, 'resources', 'config.json')]
  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(readFileSync(candidate, 'utf8'))
      if (parsed?.apiBaseUrl) return String(parsed.apiBaseUrl).replace(/\/+$/, '')
    } catch {
      /* try the next location */
    }
  }
  return ''
}

function updateFeedUrl() {
  try {
    return JSON.parse(readFileSync(join(process.resourcesPath || '', 'config.json'), 'utf8'))?.updateUrl || ''
  } catch {
    return ''
  }
}

// The session token is encrypted with the OS keychain (DPAPI on Windows,
// Keychain on macOS) before it ever touches the disk.
function saveToken(token) {
  const session = safeStorage.isEncryptionAvailable()
    ? { cipher: safeStorage.encryptString(token).toString('base64') }
    : { plain: token }
  writeSettings({ session })
}

function loadToken() {
  const { session } = readSettings()
  if (!session) return ''
  if (session.cipher) {
    try {
      return safeStorage.decryptString(Buffer.from(session.cipher, 'base64'))
    } catch {
      return ''
    }
  }
  return session.plain || ''
}

function clearToken() {
  const settings = readSettings()
  delete settings.session
  mkdirSync(dirname(settingsPath()), { recursive: true })
  writeFileSync(settingsPath(), JSON.stringify(settings, null, 2), { mode: 0o600 })
}

let apiBaseUrl = (process.env.FINDTHEM_API_URL || readSettings().apiBaseUrl || bundledApiBase()).replace(/\/+$/, '')

// ─── IPC ────────────────────────────────────────────────────────────────────

ipcMain.handle('findthem:config', () => ({
  apiBaseUrl,
  token: loadToken(),
  version: app.getVersion(),
  platform: process.platform,
  googlePlacesKey: placesKey(),
}))

ipcMain.handle('findthem:set-places-key', (_event, value) => {
  const key = String(value || '').trim()
  writePlacesKey(key)
  return { ok: true, configured: Boolean(placesKey()), hasEnvKey: Boolean(process.env.GOOGLE_PLACES_API_KEY) }
})

// Engine 2: Google Maps read in a headless browser (used when no API key is set).
ipcMain.handle('findthem:scrape-maps', async (_event, payload = {}) => {
  const { search } = await import('../server/providers/googleMaps.js')
  const result = await search({
    country: payload.country || null,
    region: payload.region || null,
    cities: payload.city ? [payload.city] : [],
    categories: Array.isArray(payload.categories) ? payload.categories : [],
    keyword: payload.term || '',
    limit: Math.min(Math.max(Number(payload.limit) || 25, 1), 100),
  })
  return { records: result.records, note: result.note }
})

ipcMain.handle('findthem:place-details', async (_event, payload = {}) => {
  if (payload.source === 'google_places') {
    const { placeDetails } = await import('../server/providers/googlePlaces.js')
    return placeDetails({ placeId: payload.sourceId, apiKey: placesKey() })
  }
  const url = String(payload.sourceUrl || '')
  let parsed
  try { parsed = new URL(url) } catch { throw new Error('Invalid source URL') }
  const host = parsed.hostname.toLowerCase()
  const allowed = (host === 'www.google.com' || host === 'maps.google.com') && parsed.pathname.startsWith('/maps')
  if (!allowed || parsed.protocol !== 'https:') throw new Error('Source URL not allowed')
  const { placeDetails } = await import('../server/providers/googleMaps.js')
  return placeDetails({ url })
})

// Search, lead refresh and lead verify run on the official site worker. The
// main process makes the call so there is no CORS limit from file://.
ipcMain.handle('findthem:server-post', async (_event, payload = {}) => {
  const path = String(payload.path || '')
  if (!/^\/api\/[a-z0-9/_-]+$/i.test(path)) return { ok: false, status: 0, text: '', error: 'Invalid path' }
  const body = payload.body && typeof payload.body === 'object' ? payload.body : {}
  try {
    const res = await fetch(`${OFFICIAL_ORIGIN}${path}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(payload.accessToken ? { Authorization: `Bearer ${payload.accessToken}` } : {}),
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(120000),
    })
    return { ok: res.ok, status: res.status, text: await res.text() }
  } catch (err) {
    return { ok: false, status: 0, text: '', error: err.message }
  }
})

ipcMain.handle('findthem:set-token', (_event, token) => {
  if (typeof token !== 'string' || token.length < 16) return { ok: false }
  saveToken(token)
  return { ok: true }
})

ipcMain.handle('findthem:clear-token', () => {
  clearToken()
  return { ok: true }
})

ipcMain.handle('findthem:set-api-base', (_event, url) => {
  apiBaseUrl = String(url || '').trim().replace(/\/+$/, '')
  writeSettings({ apiBaseUrl })
  return { ok: true, apiBaseUrl }
})

ipcMain.handle('findthem:quit', () => app.quit())

// ─── updates ────────────────────────────────────────────────────────────────

const VERSION_URL = `${OFFICIAL_ORIGIN}/downloads/version.json`

// Public half of the offline update-signing key. The private key stays on the
// release computer and never goes to the site or the repository.
const UPDATE_PUBLIC_KEY = `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAz/nk46BN6GLGFhW4bDmi9/h4+QV0/fd1ysVqAJN5ZXk=
-----END PUBLIC KEY-----`

function verifyManifestSignature(version, sha256, file, signature) {
  if (!signature) return false
  try {
    return verify(
      null,
      Buffer.from(`${version}\n${sha256}\n${file}`, 'utf8'),
      createPublicKey(UPDATE_PUBLIC_KEY),
      Buffer.from(String(signature), 'base64'),
    )
  } catch {
    return false
  }
}

function compareVersions(a, b) {
  const left = String(a || '').split('.').map((n) => Number(n) || 0)
  const right = String(b || '').split('.').map((n) => Number(n) || 0)
  for (let i = 0; i < Math.max(left.length, right.length); i += 1) {
    if ((left[i] || 0) > (right[i] || 0)) return 1
    if ((left[i] || 0) < (right[i] || 0)) return -1
  }
  return 0
}

// Reads the published version file. The version number is the single source of
// truth: it changes with every release, so the app never hard-codes one.
ipcMain.handle('findthem:update-check', async () => {
  const current = app.getVersion()
  try {
    const res = await fetch(`${VERSION_URL}?t=${Date.now()}`, { signal: AbortSignal.timeout(10000) })
    if (!res.ok) throw new Error(`version file ${res.status}`)
    const manifest = await res.json()
    const latest = String(manifest.version || '')
    const path = String(manifest.url || manifest.file || '')
    if (!latest || !path) throw new Error('version file is incomplete')
    const url = path.startsWith('http') ? path : `${OFFICIAL_ORIGIN}${path.startsWith('/') ? '' : '/'}${path}`
    const date = typeof manifest.date === 'string' ? manifest.date : ''
    const file = String(manifest.file || path.split('/').pop() || '')
    const sha256 = typeof manifest.sha256 === 'string' ? manifest.sha256.toLowerCase() : ''
    const signature = typeof manifest.signature === 'string' ? manifest.signature : ''
    const available = compareVersions(latest, current) > 0
    // An update is accepted only when the manifest carries a valid signature
    // made with the offline release key (the site alone cannot forge one).
    if (available) {
      if (!/^[a-f0-9]{64}$/.test(sha256) || !verifyManifestSignature(latest, sha256, file, signature)) {
        throw new Error('Update manifest signature is not valid')
      }
    }
    return { current, latest, date, available, url, sha256, signed: available ? true : undefined }
  } catch (err) {
    return { current, latest: current, available: false, error: String(err?.message || err) }
  }
})

// Downloads the new installer, starts it, then quits so the installer can
// replace the running files.
ipcMain.handle('findthem:update-install', async (event, payload = {}) => {
  const { url, sha256 } = payload && typeof payload === 'object' ? payload : {}
  const link = String(url || '')
  const expected = String(sha256 || '').toLowerCase()
  if (!/^https:\/\/agent-fox-web-tw41ao\.freebuff\.site\/downloads\/.+\.exe$/i.test(link)) {
    return { ok: false, error: 'Invalid update link' }
  }
  if (!/^[a-f0-9]{64}$/.test(expected)) {
    return { ok: false, error: 'Missing update checksum' }
  }
  const target = join(app.getPath('temp'), `AGENT-FOX-Update-${Date.now()}.exe`)
  try {
    const res = await fetch(link, { signal: AbortSignal.timeout(900000) })
    if (!res.ok || !res.body) return { ok: false, error: `Download failed (${res.status})` }
    const total = Number(res.headers.get('content-length') || 0)
    const parts = []
    let received = 0
    for await (const chunk of res.body) {
      parts.push(Buffer.from(chunk))
      received += chunk.length
      if (total) event.sender.send('findthem:update-progress', Math.min(99, Math.round((received / total) * 100)))
    }
    const file = Buffer.concat(parts)
    const actual = createHash('sha256').update(file).digest('hex')
    if (actual !== expected) {
      return { ok: false, error: 'Update checksum does not match' }
    }
    writeFileSync(target, file)
    event.sender.send('findthem:update-progress', 100)
    spawn(target, [], { detached: true, stdio: 'ignore' }).unref()
    setTimeout(() => app.quit(), 1200)
    return { ok: true }
  } catch (err) {
    return { ok: false, error: String(err?.message || err) }
  }
})

// ─── windows ────────────────────────────────────────────────────────────────

const iconPath = join(ROOT, 'build', 'icon.png')

function splashWindow() {
  const splash = new BrowserWindow({
    width: 460,
    height: 300,
    frame: false,
    resizable: false,
    show: false,
    backgroundColor: '#0b1220',
    icon: existsSync(iconPath) ? iconPath : undefined,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
  })
  splash.loadFile(join(__dirname, 'splash.html'))
  splash.once('ready-to-show', () => splash.show())
  return splash
}

function createMainWindow({ show = true } = {}) {
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1080,
    minHeight: 720,
    show: false,
    backgroundColor: '#0b1220',
    title: 'AGENT FOX',
    icon: existsSync(iconPath) ? iconPath : undefined,
    autoHideMenuBar: false,
    webPreferences: {
      preload: join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      additionalArguments: [`--findthem-version=${app.getVersion()}`],
    },
  })

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) shell.openExternal(url)
    return { action: 'deny' }
  })

  win.webContents.on('will-navigate', (event, url) => {
    const isLocal = url.startsWith('file://') || url.startsWith('http://127.0.0.1:5173')
    if (!isLocal) {
      event.preventDefault()
      if (/^https?:/i.test(url)) shell.openExternal(url)
    }
  })

  if (isDev) win.loadURL('http://127.0.0.1:5173')
  else win.loadFile(join(ROOT, 'dist', 'index.html'))

  if (show) {
    win.once('ready-to-show', () => win.show())
  }
  return win
}

function buildMenu() {
  const template = [
    ...(process.platform === 'darwin'
      ? [{ role: 'appMenu' }]
      : []),
    {
      label: 'File',
      submenu: [
        { label: 'Dashboard', accelerator: 'CmdOrCtrl+1', click: () => focusRoute('#/app') },
        { label: 'Find leads', accelerator: 'CmdOrCtrl+2', click: () => focusRoute('#/app/search') },
        { label: 'Saved leads', accelerator: 'CmdOrCtrl+3', click: () => focusRoute('#/app/leads') },
        { type: 'separator' },
        process.platform === 'darwin' ? { role: 'close' } : { role: 'quit' },
      ],
    },
    { role: 'editMenu' },
    {
      label: 'View',
      submenu: [
        { role: 'reload' },
        { role: 'forceReload' },
        { role: 'toggleDevTools' },
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
    {
      label: 'Help',
      submenu: [
        {
          label: 'AGENT FOX website',
          click: () => shell.openExternal('https://findthem.app'),
        },
        {
          label: `Version ${app.getVersion()}`,
          enabled: false,
        },
      ],
    },
  ]
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}

function focusRoute(hash) {
  const [win] = BrowserWindow.getAllWindows()
  if (!win) return
  win.loadFile(join(ROOT, 'dist', 'index.html'), { hash: hash.replace('#', '') })
}

// ─── updates ────────────────────────────────────────────────────────────────

async function checkForUpdates() {
  if (!app.isPackaged) return
  const feed = updateFeedUrl()
  if (!feed) return
  try {
    const { autoUpdater } = await import('electron-updater')
    autoUpdater.setFeedURL({ provider: 'generic', url: feed })
    autoUpdater.autoDownload = true
    await autoUpdater.checkForUpdatesAndNotify()
  } catch (error) {
    console.warn('[findthem] update check skipped:', error?.message || error)
  }
}

// ─── self test (used by the release pipeline and by me) ─────────────────────

async function runSelfTest(win, testToken = '') {
  const route = (hash) => win.loadFile(join(ROOT, 'dist', 'index.html'), { hash })
  const settle = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
  const grab = () =>
    Promise.race([
      win.webContents.capturePage(),
      new Promise((resolve) => setTimeout(() => resolve(null), 6000)),
    ])

  // Hidden windows throttle compositing, so wait for real frames before shooting.
  const settlePage = async (ms = 1600) => {
    await settle(ms)
    try {
      await win.webContents.executeJavaScript('new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 150))))')
    } catch {
      /* page may be navigating */
    }
    win.showInactive()
    await settle(450)
    await grab()
  }

  const capture = async (name) => {
    if (!screenshotDir) return null
    mkdirSync(screenshotDir, { recursive: true })
    let image = await grab()
    if (!image || image.isEmpty()) {
      // Hidden windows normally paint (paintWhenInitiallyHidden), but if a
      // capture comes back empty the window is shown for the shot.
      win.showInactive()
      await settle(500)
      image = await grab()
    }
    if (!image || image.isEmpty()) {
      console.warn(`[selftest] screenshot ${name} produced no image`)
      return null
    }
    const file = join(screenshotDir, `${name}.png`)
    writeFileSync(file, image.toPNG())
    return file
  }

  const report = { ok: false, version: app.getVersion(), platform: process.platform, apiBaseUrl, steps: [], screenshots: [] }

  console.log('[selftest] waiting for first load')
  await new Promise((resolve) => {
    if (!win.webContents.isLoading()) return resolve()
    win.webContents.once('did-finish-load', resolve)
    setTimeout(resolve, 15000)
  })
  console.log('[selftest] loaded', win.webContents.getURL())
  await settlePage(1600)

  const probe = () =>
    win.webContents.executeJavaScript(`(() => ({
      title: document.title,
      hash: location.hash || '',
      protocol: location.protocol,
      hasBridge: !!window.findthem,
      bridgeKeys: window.findthem ? Object.keys(window.findthem).sort() : [],
      rootChildren: document.getElementById('root') ? document.getElementById('root').children.length : 0,
      bodyText: (document.body.innerText || '').replace(/\\s+/g, ' ').trim().slice(0, 160),
    }))()`)

  try {
    const login = await probe()
    console.log('[selftest] probe login', JSON.stringify(login).slice(0, 200))
    report.steps.push({ name: 'login-screen', ...login })
    report.screenshots.push(await capture('desktop-login'))
    report.ok = login.hasBridge && login.rootChildren > 0 && login.protocol === 'file:'

    if (testToken) {
      saveToken(testToken)
      // A loadFile that only changes the hash is a same-document navigation, so
      // the SPA would never re-read the session. Reload for real, then route.
      win.webContents.reload()
      await settlePage(1800)
      await win.webContents.executeJavaScript("location.hash = '#/app'")
      await settlePage(1400)
      report.auth = await win.webContents.executeJavaScript(`(async () => {
        const cfg = await window.findthem.getConfig()
        const res = await fetch((cfg.apiBaseUrl || '') + '/api/auth/me', {
          headers: { Authorization: 'Bearer ' + cfg.token, 'X-FindThem-Client': 'desktop' },
        })
        const text = await res.text()
        return { tokenLength: (cfg.token || '').length, apiBaseUrl: cfg.apiBaseUrl, status: res.status, body: text.slice(0, 140) }
      })()`)
      console.log('[selftest] auth', JSON.stringify(report.auth))
    }

    for (const [name, hash] of [['dashboard', '/app'], ['search', '/app/search'], ['leads', '/app/leads']]) {
      await route(hash)
      await settlePage(1900)
      const state = await probe()
      console.log('[selftest] probe', name, JSON.stringify(state).slice(0, 200))
      report.steps.push({ name, ...state })
      const shot = await capture(`desktop-${name}`)
      if (shot) report.screenshots.push(shot)
    }

    let api = null
    if (apiBaseUrl) {
      api = await win.webContents.executeJavaScript(
        `fetch(${JSON.stringify(apiBaseUrl)} + '/api/meta', { headers: { 'X-FindThem-Client': 'desktop' } })
           .then(r => r.json()).then(d => ({ ok: true, categories: (d.categories || []).length }))
           .catch(e => ({ ok: false, error: String(e) }))`,
      )
    }
    report.api = api
  } catch (error) {
    report.error = String(error?.message || error)
  }

  console.log(`FINDTHEM_SELFTEST ${JSON.stringify(report)}`)
  app.exit(report.ok ? 0 : 1)
}

// ─── lifecycle ──────────────────────────────────────────────────────────────

const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
} else {
  app.on('second-instance', () => {
    const [win] = BrowserWindow.getAllWindows()
    if (win) {
      if (win.isMinimized()) win.restore()
      win.focus()
    }
  })

  app.whenReady().then(async () => {
    buildMenu()
    if (selfTest) {
      // Screenshot runs need a real session; the token is only ever supplied by
      // the release checks, never baked into the build.
      const testToken = process.env.FINDTHEM_TEST_TOKEN || ''
      if (testToken) clearToken()
      const win = createMainWindow({ show: false })
      await runSelfTest(win, testToken)
      return
    }
    const splash = splashWindow()
    const win = createMainWindow({ show: false })
    win.once('ready-to-show', () => {
      setTimeout(() => {
        if (!splash.isDestroyed()) splash.destroy()
        win.show()
      }, 600)
    })
    checkForUpdates()
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createMainWindow()
    })
  })

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit()
  })
}
