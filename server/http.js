import { all, get, now, run } from './db.js'

export function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers },
  })
}

export class HttpError extends Error {
  constructor(status, message, extra = {}) {
    super(message)
    this.status = status
    this.extra = extra
  }
}

export function sha256(value) {
  return new Bun.CryptoHasher('sha256').update(value).digest('hex')
}

export function parseCookies(req) {
  const header = req.headers.get('cookie') || ''
  const out = {}
  for (const part of header.split(';')) {
    const idx = part.indexOf('=')
    if (idx === -1) continue
    out[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim())
  }
  return out
}

export function cookie(name, value, { maxAge = 60 * 60 * 24 * 30, clear = false } = {}) {
  const secure = (process.env.APP_ORIGIN || '').startsWith('https') ? '; Secure' : ''
  if (clear) return `${name}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure}`
  return `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`
}

/** Session token from the desktop client's Authorization header, if present. */
export function bearerToken(req) {
  const header = req.headers.get('authorization') || ''
  const match = header.match(/^Bearer\s+([A-Za-z0-9]{32,})$/i)
  return match ? match[1] : null
}

export function currentSession(req) {
  const token = bearerToken(req) || parseCookies(req).la_sid
  if (!token) return { user: null }
  const hash = sha256(token)
  const row = get(
    `SELECT s.token_hash, s.expires_at, u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?`,
    [hash],
  )
  if (!row) return { user: null }
  if (new Date(row.expires_at).getTime() < Date.now()) {
    run('DELETE FROM sessions WHERE token_hash = ?', [hash])
    return { user: null }
  }
  return { user: row }
}

export function requireUser(req) {
  const { user } = currentSession(req)
  if (!user) throw new HttpError(401, 'Authentication required')
  return user
}

/** Blocks cross-site state-changing requests when an Origin header is present. */
export function assertSameOrigin(req) {
  // A bearer token is presented explicitly on every request, so it is not an
  // ambient credential and cannot be replayed by a cross-site form post.
  if (bearerToken(req)) return
  const origin = req.headers.get('origin')
  if (!origin) return
  // The packaged desktop client is configured explicitly in CORS_ORIGINS
  // (defaults to `null`, the origin of a file:// shell).
  const desktopOrigins = (process.env.CORS_ORIGINS || 'null').split(',').map((s) => s.trim())
  if (desktopOrigins.includes(origin) || desktopOrigins.includes('*')) return
  const host = req.headers.get('host')
  try {
    if (new URL(origin).host !== host) throw new HttpError(403, 'Cross-origin request refused')
  } catch (err) {
    if (err instanceof HttpError) throw err
    throw new HttpError(403, 'Invalid Origin header')
  }
}

export function createSession(userId) {
  const token = crypto.randomUUID().replace(/-/g, '') + crypto.randomUUID().replace(/-/g, '')
  run('INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)', [
    sha256(token),
    userId,
    now(),
    new Date(Date.now() + 30 * 86400000).toISOString(),
  ])
  return token
}

export function destroySession(req) {
  const token = bearerToken(req) || parseCookies(req).la_sid
  if (token) run('DELETE FROM sessions WHERE token_hash = ?', [sha256(token)])
}

/**
 * CORS for the packaged desktop client. It sends `Origin: null` (file:// shell)
 * and authenticates with a bearer token, never with cookies.
 * Allow additional origins by setting CORS_ORIGINS (comma separated).
 */
export function corsHeaders(req) {
  const origin = req.headers.get('origin')
  if (!origin) return {}
  const allowed = (process.env.CORS_ORIGINS || 'null')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
  if (!allowed.includes(origin) && !allowed.includes('*')) return {}
  return {
    'Access-Control-Allow-Origin': origin === 'null' ? 'null' : origin,
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-FindThem-Client',
    'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
    'Access-Control-Max-Age': '600',
    Vary: 'Origin',
  }
}

export async function readJson(req) {
  try {
    const body = await req.json()
    return body && typeof body === 'object' ? body : {}
  } catch {
    throw new HttpError(400, 'Invalid JSON body')
  }
}

export function str(value, { max = 200, required = false, field = 'field' } = {}) {
  const v = typeof value === 'string' ? value.trim() : value == null ? '' : String(value).trim()
  if (required && !v) throw new HttpError(400, `${field} is required`)
  if (v.length > max) throw new HttpError(400, `${field} is too long (max ${max} characters)`)
  return v
}

export function email(value) {
  const v = str(value, { max: 254, required: true, field: 'Email' }).toLowerCase()
  if (!/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(v)) throw new HttpError(400, 'Enter a valid email address')
  return v
}

const attempts = new Map()

export function rateLimit(key, limit = 10, windowMs = 60000) {
  const stamp = Date.now()
  const bucket = (attempts.get(key) || []).filter((t) => stamp - t < windowMs)
  if (bucket.length >= limit) throw new HttpError(429, 'Too many attempts. Please wait a minute and try again.')
  bucket.push(stamp)
  attempts.set(key, bucket)
}

export function audit(userId, delta, reason, searchId = null) {
  run('INSERT INTO credit_ledger (user_id, delta, reason, search_id, created_at) VALUES (?, ?, ?, ?, ?)', [
    userId,
    delta,
    reason,
    searchId,
    now(),
  ])
}

export function ownedList(table, id, userId) {
  const row = all(`SELECT * FROM ${table} WHERE id = ? AND user_id = ?`, [Number(id), userId])[0]
  if (!row) throw new HttpError(404, 'Not found')
  return row
}
