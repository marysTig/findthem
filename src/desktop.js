/**
 * Bridge to the Electron shell. In the browser build there is no `window.findthem`,
 * so every helper is a no-op and the app keeps using same-origin cookies.
 */
const bridge = typeof window !== 'undefined' ? window.findthem : undefined

export const isDesktop = Boolean(bridge)
export const platform = bridge?.platform || 'web'
// The Electron shell reports the installed version (preload exposes it as
// `version`). In the browser we use the version baked in at build time, so the
// label is never a hardcoded fallback.
export const appVersion = bridge?.appVersion || bridge?.version || __APP_VERSION__
export const desktopApiBase = bridge?.apiBaseUrl || ''

let apiBase = bridge?.apiBaseUrl || ''
let token = null
let ready = false

export const getApiBase = () => apiBase
export const getToken = () => token

/** Reads the stored session + server URL from the OS-protected store. */
export async function initDesktop() {
  if (!bridge || ready) return
  ready = true
  try {
    const stored = await bridge.getConfig()
    if (stored?.apiBaseUrl) apiBase = stored.apiBaseUrl
    if (stored?.token) token = stored.token
  } catch {
    /* fall back to defaults; the login screen offers the server field */
  }
}

export async function saveApiBase(url) {
  apiBase = String(url || '').replace(/\/+$/, '')
  if (bridge) await bridge.setApiBase(apiBase)
}

export async function persistToken(value) {
  token = value || null
  if (!bridge) return
  if (token) await bridge.setToken(token)
  else await bridge.clearToken()
}

export async function forgetToken() {
  token = null
  if (bridge) await bridge.clearToken()
}

export function quitDesktop() {
  bridge?.quit?.()
}

/** Asks the shell for the published version and compares it with this build. */
export function checkUpdate() {
  return bridge?.updateCheck ? bridge.updateCheck() : Promise.resolve(null)
}

/** Downloads and starts the new installer, then the app quits. */
export function installUpdate(url, sha256) {
  return bridge?.updateInstall
    ? bridge.updateInstall({ url, sha256 })
    : Promise.resolve({ ok: false, error: 'Needs the desktop app' })
}

/** Formats the release date (YYYY-MM-DD) for the update button. */
export function formatUpdateDate(date) {
  if (!date) return ''
  const parsed = new Date(`${date}T00:00:00`)
  if (Number.isNaN(parsed.getTime())) return ''
  return parsed.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
}

export function onUpdateProgress(callback) {
  return bridge?.onUpdateProgress ? bridge.onUpdateProgress(callback) : () => {}
}
