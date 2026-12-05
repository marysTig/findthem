/**
 * Bridge to the Electron shell. In the browser build there is no `window.findthem`,
 * so every helper is a no-op and the app keeps using same-origin cookies.
 */
const bridge = typeof window !== 'undefined' ? window.findthem : undefined

export const isDesktop = Boolean(bridge)
export const platform = bridge?.platform || 'web'
export const appVersion = bridge?.appVersion || ''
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
