import { getApiBase, getToken, isDesktop, forgetToken } from './desktop.js'

/**
 * Absolute URL for the API. In the browser this is a same-origin path; in the
 * desktop shell it targets the configured (online) FindThem server.
 */
const url = (path) => (getApiBase() ? `${getApiBase()}${path}` : path)

function authHeaders(extra = {}) {
  const headers = { ...extra }
  if (isDesktop) headers['X-FindThem-Client'] = 'desktop'
  const token = getToken()
  if (token) headers.Authorization = `Bearer ${token}`
  return headers
}

export class ApiError extends Error {
  constructor(message, status, code, data) {
    super(message)
    this.status = status
    this.code = code
    this.data = data
  }
}

export async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch(url(path), {
    method,
    credentials: isDesktop ? 'omit' : 'same-origin',
    headers: authHeaders(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const type = res.headers.get('content-type') || ''
  const data = type.includes('application/json') ? await res.json().catch(() => ({})) : await res.text()
  if (!res.ok) {
    if (res.status === 401 && isDesktop) await forgetToken()
    const message = typeof data === 'string' && data ? data : data?.error || 'Request failed'
    throw new ApiError(message, res.status, data?.code, data)
  }
  return data
}

export async function downloadExport(payload) {
  const res = await fetch(url('/api/exports'), {
    method: 'POST',
    credentials: isDesktop ? 'omit' : 'same-origin',
    headers: authHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  })
  if (!res.ok) {
    const data = await res.json().catch(() => ({}))
    throw new ApiError(data?.error || 'Export failed', res.status, data?.code)
  }
  const blob = await res.blob()
  const disposition = res.headers.get('content-disposition') || ''
  const match = disposition.match(/filename="([^"]+)"/)
  const filename = match ? match[1] : `findthem-export.${payload.format || 'csv'}`
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
  return {
    filename,
    count: Number(res.headers.get('x-export-count') || 0),
    skipped: Number(res.headers.get('x-export-skipped') || 0),
  }
}

export const fmtDate = (iso) => {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '—'
  return d.toLocaleDateString(undefined, { day: '2-digit', month: 'short', year: 'numeric' })
}

export const fmtDateTime = (iso) => {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '—'
  return d.toLocaleString(undefined, { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })
}

export const numberFmt = (n) => Number(n || 0).toLocaleString()

export const providerLabel = (id) =>
  ({ demo: 'Demo data', overpass: 'OpenStreetMap (Overpass)', photon: 'OpenStreetMap (Photon)' }[id] || id || '—')
