import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { all, db, get, now, publicUser, run } from './db.js'
import {
  assertSameOrigin, audit, cookie, corsHeaders, createSession, currentSession, destroySession, email as parseEmail,
  HttpError, json, rateLimit, readJson, requireUser, sha256, str,
} from './http.js'
import { CATEGORIES, PLANS, PLAN_LIST, can, limitsOf, paymentStatus } from './plans.js'
import { locationIndex } from './geo.js'
import { allowsExport, providerStatus, runSearch } from './providers/index.js'
import { ingestSearch, leadRow, querySearchResults, refreshFromSource, verifyWebsite } from './leads.js'
import { slug, toCsv, toRows, toXlsx } from './exports.js'

const PORT = Number(process.env.PORT || 8787)
const HOST = process.env.HOST || '127.0.0.1'
const RATE_LIMIT_RESULTS = 500
const VALID_STATUSES = ['new', 'contacted', 'interested', 'converted']

// ─── helpers ────────────────────────────────────────────────────────────────

const arrays = (v, max) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string' && x.trim()).map((x) => x.trim()).slice(0, max) : [])

const idList = (v, max) => (Array.isArray(v) ? v.map(Number).filter((n) => Number.isFinite(n)).slice(0, max) : [])

function parseFilters(input = {}) {
  const pick = (v) => (['yes', 'no'].includes(v) ? v : 'any')
  return {
    q: str(input.q, { max: 100 }),
    hasWebsite: pick(input.hasWebsite),
    hasPhone: pick(input.hasPhone),
    hasEmail: pick(input.hasEmail),
    minScore: Math.min(Math.max(Number(input.minScore) || 0, 0), 100),
    dedupe: !!input.dedupe,
    categories: arrays(input.categories, 8),
    cities: arrays(input.cities, 20),
    sort: str(input.sort, { max: 20 }) || 'score',
    dir: input.dir === 'asc' ? 'asc' : 'desc',
    page: Math.max(Number(input.page) || 1, 1),
    perPage: Math.min(Math.max(Number(input.perPage) || 25, 5), 100),
  }
}

function advancedUsed(filters) {
  return (
    filters.hasWebsite !== 'any' ||
    filters.hasPhone !== 'any' ||
    filters.hasEmail !== 'any' ||
    filters.minScore > 0 ||
    filters.dedupe
  )
}

function assertFeature(user, feature, planName) {
  if (!can(user, feature)) {
    throw new HttpError(403, `Your ${PLANS[user.plan]?.name || 'current'} plan does not include this feature. Upgrade to ${planName} to unlock it.`, {
      code: 'plan_required',
      feature,
    })
  }
}

function savedRow(r) {
  return {
    savedId: r.saved_id,
    status: r.status,
    savedAt: r.created_at,
    updatedAt: r.updated_at,
    lead: leadRow(r),
  }
}

function userSubscription(userId) {
  return get('SELECT * FROM subscriptions WHERE user_id = ? ORDER BY id DESC LIMIT 1', [userId])
}

function planPayload(user) {
  const plan = PLANS[user.plan] || PLANS.starter
  return {
    id: plan.id,
    name: plan.name,
    price: plan.price,
    credits: plan.credits,
    status: user.plan_status,
    limits: plan.limits,
    features: plan.features,
    trialEndsAt: user.trial_ends_at,
  }
}

// ─── auth ───────────────────────────────────────────────────────────────────

async function signup(req) {
  assertSameOrigin(req)
  const body = await readJson(req)
  const fullName = str(body.fullName, { max: 80, required: true, field: 'Full name' })
  const mail = parseEmail(body.email)
  const password = typeof body.password === 'string' ? body.password : ''
  const company = str(body.company, { max: 100 })
  const country = str(body.country, { max: 100 })

  if (password.length < 8) throw new HttpError(400, 'Password must be at least 8 characters long')
  if (password.length > 200) throw new HttpError(400, 'Password is too long')
  if (get('SELECT id FROM users WHERE email = ?', [mail])) {
    throw new HttpError(409, 'An account with this email already exists. Try signing in instead.')
  }

  const requestedTrial = (process.env.DEFAULT_TRIAL_PLAN || 'pro').toLowerCase()
  const trialPlan = PLANS[requestedTrial] ? requestedTrial : 'starter'
  const credits = PLANS[trialPlan].credits
  const hash = await Bun.password.hash(password)

  const inserted = run(
    `INSERT INTO users (email, password_hash, full_name, company, country, plan, plan_status, trial_ends_at,
       credits_remaining, created_at) VALUES (?, ?, ?, ?, ?, ?, 'trial', ?, ?, ?)`,
    [mail, hash, fullName, company || null, country || null, trialPlan,
      new Date(Date.now() + 14 * 86400000).toISOString(), credits, now()],
  )
  const userId = Number(inserted.lastInsertRowid)
  run(
    `INSERT INTO subscriptions (user_id, plan, status, provider, provider_ref, current_period_end, created_at)
     VALUES (?, ?, 'trial', 'none', NULL, ?, ?)`,
    [userId, trialPlan, new Date(Date.now() + 14 * 86400000).toISOString(), now()],
  )
  audit(userId, credits, 'Trial credits')

  const token = createSession(userId)
  const user = get('SELECT * FROM users WHERE id = ?', [userId])
  const payload = { user: publicUser(user), plan: planPayload(user) }
  // Desktop clients keep the session token in the OS keychain and send it as a
  // bearer credential; browsers keep using the HttpOnly cookie only.
  if (req.headers.get('x-findthem-client') === 'desktop') payload.token = token
  return json(payload, 201, { 'Set-Cookie': cookie('la_sid', token) })
}

async function login(req) {
  assertSameOrigin(req)
  const body = await readJson(req)
  const mail = parseEmail(body.email)
  const password = typeof body.password === 'string' ? body.password : ''
  rateLimit(`login:${mail}`, 12, 60000)

  const user = get('SELECT * FROM users WHERE email = ?', [mail])
  const ok = user ? await Bun.password.verify(password, user.password_hash) : false
  if (!ok) throw new HttpError(401, 'Invalid email or password')

  const token = createSession(user.id)
  const payload = { user: publicUser(user), plan: planPayload(user) }
  if (req.headers.get('x-findthem-client') === 'desktop') payload.token = token
  return json(payload, 200, { 'Set-Cookie': cookie('la_sid', token) })
}

function logout(req) {
  assertSameOrigin(req)
  destroySession(req)
  return json({ ok: true }, 200, { 'Set-Cookie': cookie('la_sid', '', { clear: true }) })
}

function me(req) {
  const { user } = currentSession(req)
  if (!user) return json({ user: null, payment: paymentStatus() })
  return json({ user: publicUser(user), plan: planPayload(user), payment: paymentStatus() })
}

async function forgotPassword(req) {
  assertSameOrigin(req)
  const body = await readJson(req)
  const mail = parseEmail(body.email)
  rateLimit(`forgot:${mail}`, 5, 60000)

  const user = get('SELECT * FROM users WHERE email = ?', [mail])
  const smtpConfigured = !!process.env.SMTP_HOST
  let resetUrl = null

  if (user) {
    const token = crypto.randomUUID().replace(/-/g, '') + crypto.randomUUID().replace(/-/g, '')
    run('UPDATE users SET reset_token_hash = ?, reset_expires_at = ? WHERE id = ?', [
      sha256(token), new Date(Date.now() + 3600000).toISOString(), user.id,
    ])
    // No email provider is connected, so the token cannot be mailed yet.
    if (!smtpConfigured) resetUrl = `/reset?token=${token}`
  }

  return json({
    ok: true,
    message: user
      ? 'If this email has an account, a password reset link has been created.'
      : 'If this email has an account, a password reset link has been created.',
    delivery: smtpConfigured ? 'email' : 'pending_configuration',
    deliveryNote: smtpConfigured
      ? 'A reset email was sent.'
      : 'Email delivery is not configured (SMTP_HOST missing), so the link is shown here instead of being emailed.',
    resetUrl,
  })
}

async function resetPassword(req) {
  assertSameOrigin(req)
  const body = await readJson(req)
  const token = str(body.token, { max: 200, required: true, field: 'Reset token' })
  const password = typeof body.password === 'string' ? body.password : ''
  if (password.length < 8) throw new HttpError(400, 'Password must be at least 8 characters long')

  const hash = sha256(token)
  const user = get('SELECT * FROM users WHERE reset_token_hash = ?', [hash])
  if (!user || !user.reset_expires_at || new Date(user.reset_expires_at).getTime() < Date.now()) {
    throw new HttpError(400, 'This reset link is invalid or has expired. Request a new one.')
  }
  run('UPDATE users SET password_hash = ?, reset_token_hash = NULL, reset_expires_at = NULL WHERE id = ?', [
    await Bun.password.hash(password), user.id,
  ])
  run('DELETE FROM sessions WHERE user_id = ?', [user.id])
  return json({ ok: true })
}

async function updateProfile(req) {
  assertSameOrigin(req)
  const user = requireUser(req)
  const body = await readJson(req)
  const fullName = str(body.fullName, { max: 80, required: true, field: 'Full name' })
  const company = str(body.company, { max: 100 })
  const country = str(body.country, { max: 100 })
  run('UPDATE users SET full_name = ?, company = ?, country = ? WHERE id = ?', [fullName, company || null, country || null, user.id])
  return json({ user: publicUser(get('SELECT * FROM users WHERE id = ?', [user.id])) })
}

async function changePassword(req) {
  assertSameOrigin(req)
  const user = requireUser(req)
  const body = await readJson(req)
  const current = typeof body.currentPassword === 'string' ? body.currentPassword : ''
  const next = typeof body.newPassword === 'string' ? body.newPassword : ''
  if (!(await Bun.password.verify(current, user.password_hash))) throw new HttpError(400, 'Current password is incorrect')
  if (next.length < 8) throw new HttpError(400, 'New password must be at least 8 characters long')
  run('UPDATE users SET password_hash = ? WHERE id = ?', [await Bun.password.hash(next), user.id])
  return json({ ok: true })
}

// ─── dashboard ──────────────────────────────────────────────────────────────

function dashboard(req) {
  const user = requireUser(req)
  const searches = all('SELECT * FROM searches WHERE user_id = ? ORDER BY id DESC LIMIT 6', [user.id])
  const searchCount = get('SELECT COUNT(*) AS n FROM searches WHERE user_id = ?', [user.id]).n
  const discovered = get(
    `SELECT COUNT(DISTINCT sb.business_id) AS n FROM search_businesses sb
     JOIN searches s ON s.id = sb.search_id WHERE s.user_id = ?`,
    [user.id],
  ).n
  const savedCount = get('SELECT COUNT(*) AS n FROM saved_leads WHERE user_id = ?', [user.id]).n
  const exportsCount = get('SELECT COUNT(*) AS n FROM exports WHERE user_id = ?', [user.id]).n
  const recentExports = all('SELECT * FROM exports WHERE user_id = ? ORDER BY id DESC LIMIT 5', [user.id])
  const statusRows = all('SELECT status, COUNT(*) AS n FROM saved_leads WHERE user_id = ? GROUP BY status', [user.id])
  const statuses = Object.fromEntries(VALID_STATUSES.map((s) => [s, 0]))
  for (const row of statusRows) statuses[row.status] = row.n
  const creditsUsed = get(
    'SELECT COALESCE(SUM(results_count),0) AS n FROM searches WHERE user_id = ? AND credits_spent > 0',
    [user.id],
  ).n

  return json({
    stats: {
      leadsDiscovered: discovered,
      leadsSaved: savedCount,
      searches: searchCount,
      creditsRemaining: user.credits_remaining,
      creditsUsed,
      exports: exportsCount,
      statuses,
    },
    recentSearches: searches.map((s) => ({
      id: s.id, label: s.label, provider: s.provider, mode: s.mode, resultsCount: s.results_count,
      creditsSpent: s.credits_spent, country: s.country, region: s.region, createdAt: s.created_at,
    })),
    recentExports: recentExports.map((e) => ({
      id: e.id, format: e.format, scope: e.scope, scopeLabel: e.scope_label, leadsCount: e.leads_count,
      filename: e.filename, createdAt: e.created_at,
    })),
    plan: planPayload(user),
    subscription: userSubscription(user.id),
    user: publicUser(user),
  })
}

// ─── discovery ──────────────────────────────────────────────────────────────

async function createSearch(req) {
  assertSameOrigin(req)
  const user = requireUser(req)
  const body = await readJson(req)

  const country = str(body.country, { max: 100 })
  const region = str(body.region, { max: 100 })
  const cities = arrays(body.cities, 10)
  const categories = arrays(body.categories, 8).filter((c) => CATEGORIES.some((x) => x.key === c))
  const keyword = str(body.keyword, { max: 100 })
  const customCategory = str(body.customCategory, { max: 100 })
  const filters = parseFilters(body.filters)
  const limit = Math.min(Math.max(Number(body.limit) || 25, 1), limitsOf(user).maxResults, RATE_LIMIT_RESULTS)

  if (!country && !region && cities.length === 0 && !keyword) {
    throw new HttpError(400, 'Choose a location (country, region or city) or add a keyword before searching.')
  }
  if (!categories.length && !customCategory && !keyword) {
    throw new HttpError(400, 'Select at least one business category.')
  }
  if (advancedUsed(filters)) assertFeature(user, 'advancedFilters', 'Growth')

  const ctx = { country, region, cities, categories, keyword, customCategory, filters, limit }
  const result = await runSearch({
    country, region, cities, categories, keyword: customCategory || keyword, limit,
  })

  const ingested = ingestSearch({ user, ctx, result })
  const fresh = get('SELECT * FROM users WHERE id = ?', [user.id])

  return json({
    ...ingested,
    user: publicUser(fresh),
    filters,
    query: { country, region, cities, categories, keyword, customCategory },
  })
}

function searchResults(req, params) {
  const user = requireUser(req)
  const searchId = Number(params.id)
  const search = get('SELECT * FROM searches WHERE id = ? AND user_id = ?', [searchId, user.id])
  if (!search) throw new HttpError(404, 'Search not found')

  const url = new URL(req.url)
  const filters = parseFilters({
    q: url.searchParams.get('q') || '',
    hasWebsite: url.searchParams.get('hasWebsite'),
    hasPhone: url.searchParams.get('hasPhone'),
    hasEmail: url.searchParams.get('hasEmail'),
    minScore: url.searchParams.get('minScore'),
    dedupe: url.searchParams.get('dedupe') === '1',
    categories: url.searchParams.get('categories')?.split(',').filter(Boolean),
    cities: url.searchParams.get('cities')?.split(',').filter(Boolean),
    sort: url.searchParams.get('sort'),
    dir: url.searchParams.get('dir'),
    page: url.searchParams.get('page'),
    perPage: url.searchParams.get('perPage'),
  })
  if (advancedUsed(filters)) assertFeature(user, 'advancedFilters', 'Growth')

  const data = querySearchResults(searchId, filters)
  const savedMap = new Map(
    all(
      `SELECT sl.business_id, sl.id, sl.status FROM saved_leads sl
       JOIN search_businesses sb ON sb.business_id = sl.business_id
       WHERE sl.user_id = ? AND sb.search_id = ?`,
      [user.id, searchId],
    ).map((r) => [r.business_id, r]),
  )

  return json({
    search: {
      id: search.id, label: search.label, provider: search.provider, mode: search.mode, note: search.notes,
      resultsCount: search.results_count, creditsSpent: search.credits_spent, createdAt: search.created_at,
    },
    ...data,
    rows: data.rows.map((row) => ({
      ...row,
      savedId: savedMap.get(row.id)?.id || null,
      savedStatus: savedMap.get(row.id)?.status || null,
    })),
  })
}

function searchHistory(req) {
  const user = requireUser(req)
  const rows = all('SELECT * FROM searches WHERE user_id = ? ORDER BY id DESC LIMIT 50', [user.id])
  return json({
    searches: rows.map((s) => ({
      id: s.id, label: s.label, provider: s.provider, mode: s.mode, resultsCount: s.results_count,
      creditsSpent: s.credits_spent, createdAt: s.created_at,
      query: { country: s.country, region: s.region, cities: JSON.parse(s.cities || '[]'), categories: JSON.parse(s.categories || '[]'), keyword: s.keyword },
    })),
  })
}

function deleteSearch(req, params) {
  assertSameOrigin(req)
  const user = requireUser(req)
  run('DELETE FROM searches WHERE id = ? AND user_id = ?', [Number(params.id), user.id])
  return json({ ok: true })
}

function businessDetail(req, params) {
  const user = requireUser(req)
  const business = get('SELECT * FROM businesses WHERE id = ?', [Number(params.id)])
  if (!business) throw new HttpError(404, 'Lead not found')
  const saved = get('SELECT * FROM saved_leads WHERE user_id = ? AND business_id = ?', [user.id, business.id])
  const notes = saved
    ? all('SELECT * FROM lead_notes WHERE user_id = ? AND saved_lead_id = ? ORDER BY id DESC', [user.id, saved.id])
    : []
  const lists = saved
    ? all(
      `SELECT l.id, l.name FROM lead_lists l JOIN lead_list_items i ON i.list_id = l.id
       WHERE l.user_id = ? AND i.saved_lead_id = ?`,
      [user.id, saved.id],
    )
    : []
  return json({
    lead: leadRow(business),
    saved: saved ? { savedId: saved.id, status: saved.status, savedAt: saved.created_at } : null,
    notes: notes.map((n) => ({ id: n.id, body: n.body, createdAt: n.created_at })),
    lists,
    provider: providerStatus().find((p) => p.id === business.source) || null,
  })
}

async function refreshSource(req, params) {
  assertSameOrigin(req)
  requireUser(req)
  return json(await refreshFromSource(Number(params.id)))
}

async function checkWebsite(req, params) {
  assertSameOrigin(req)
  requireUser(req)
  const businessId = Number(params.id)
  const result = await verifyWebsite(businessId)
  const business = get('SELECT * FROM businesses WHERE id = ?', [businessId])
  return json({ ...result, lead: business ? leadRow(business) : null })
}

// ─── saved leads / CRM ──────────────────────────────────────────────────────

async function saveLeads(req) {
  assertSameOrigin(req)
  const user = requireUser(req)
  const body = await readJson(req)
  const ids = idList(body.businessIds, 500)
  if (!ids.length) throw new HttpError(400, 'Select at least one lead to save')

  let added = 0
  for (const id of ids) {
    if (!get('SELECT id FROM businesses WHERE id = ?', [id])) continue
    const exists = get('SELECT id FROM saved_leads WHERE user_id = ? AND business_id = ?', [user.id, id])
    if (exists) continue
    run('INSERT INTO saved_leads (user_id, business_id, status, created_at, updated_at) VALUES (?, ?, "new", ?, ?)', [
      user.id, id, now(), now(),
    ])
    added += 1
  }
  return json({ added, total: get('SELECT COUNT(*) AS n FROM saved_leads WHERE user_id = ?', [user.id]).n })
}

function listSaved(req) {
  const user = requireUser(req)
  const url = new URL(req.url)
  const q = str(url.searchParams.get('q'), { max: 100 })
  const status = url.searchParams.get('status') || ''
  const listId = Number(url.searchParams.get('listId')) || 0
  const page = Math.max(Number(url.searchParams.get('page')) || 1, 1)
  const perPage = Math.min(Math.max(Number(url.searchParams.get('perPage')) || 25, 5), 100)

  const where = ['sl.user_id = ?']
  const params = [user.id]
  if (q) {
    where.push('(b.name LIKE ? OR b.city LIKE ? OR b.category_label LIKE ?)')
    params.push(`%${q}%`, `%${q}%`, `%${q}%`)
  }
  if (VALID_STATUSES.includes(status)) {
    where.push('sl.status = ?')
    params.push(status)
  }
  if (listId) {
    where.push('EXISTS (SELECT 1 FROM lead_list_items i WHERE i.saved_lead_id = sl.id AND i.list_id = ?)')
    params.push(listId)
  }

  const total = get(
    `SELECT COUNT(*) AS n FROM saved_leads sl JOIN businesses b ON b.id = sl.business_id WHERE ${where.join(' AND ')}`,
    params,
  ).n
  const rows = all(
    `SELECT sl.id AS saved_id, sl.status, sl.created_at, sl.updated_at, b.*
     FROM saved_leads sl JOIN businesses b ON b.id = sl.business_id
     WHERE ${where.join(' AND ')} ORDER BY sl.updated_at DESC LIMIT ? OFFSET ?`,
    [...params, perPage, (page - 1) * perPage],
  )

  return json({
    rows: rows.map(savedRow),
    total,
    page,
    perPage,
    pages: Math.max(1, Math.ceil(total / perPage)),
    counts: Object.fromEntries(
      VALID_STATUSES.map((s) => [
        s,
        get('SELECT COUNT(*) AS n FROM saved_leads WHERE user_id = ? AND status = ?', [user.id, s]).n,
      ]),
    ),
  })
}

async function updateSaved(req, params) {
  assertSameOrigin(req)
  const user = requireUser(req)
  const body = await readJson(req)
  const status = str(body.status, { max: 20, required: true, field: 'Status' })
  if (!VALID_STATUSES.includes(status)) throw new HttpError(400, 'Unknown lead status')
  assertFeature(user, 'crm', 'Pro')
  const row = get('SELECT id FROM saved_leads WHERE id = ? AND user_id = ?', [Number(params.id), user.id])
  if (!row) throw new HttpError(404, 'Saved lead not found')
  run('UPDATE saved_leads SET status = ?, updated_at = ? WHERE id = ?', [status, now(), row.id])
  return json({ ok: true, status })
}

function deleteSaved(req, params) {
  assertSameOrigin(req)
  const user = requireUser(req)
  run('DELETE FROM saved_leads WHERE id = ? AND user_id = ?', [Number(params.id), user.id])
  return json({ ok: true })
}

async function bulkDeleteSaved(req) {
  assertSameOrigin(req)
  const user = requireUser(req)
  const body = await readJson(req)
  const ids = idList(body.ids, 500)
  if (!ids.length) throw new HttpError(400, 'Select at least one lead')
  let removed = 0
  for (const id of ids) {
    const res = run('DELETE FROM saved_leads WHERE id = ? AND user_id = ?', [id, user.id])
    removed += res.changes
  }
  return json({ removed })
}

async function addNote(req, params) {
  assertSameOrigin(req)
  const user = requireUser(req)
  const body = await readJson(req)
  const text = str(body.body, { max: 2000, required: true, field: 'Note' })
  assertFeature(user, 'crm', 'Pro')
  const saved = get('SELECT id FROM saved_leads WHERE id = ? AND user_id = ?', [Number(params.id), user.id])
  if (!saved) throw new HttpError(404, 'Save this lead before adding notes')
  run('INSERT INTO lead_notes (user_id, saved_lead_id, body, created_at) VALUES (?, ?, ?, ?)', [user.id, saved.id, text, now()])
  run('UPDATE saved_leads SET updated_at = ? WHERE id = ?', [now(), saved.id])
  return json({ ok: true, notes: all('SELECT * FROM lead_notes WHERE saved_lead_id = ? AND user_id = ? ORDER BY id DESC', [saved.id, user.id]) })
}

function deleteNote(req, params) {
  assertSameOrigin(req)
  const user = requireUser(req)
  run('DELETE FROM lead_notes WHERE id = ? AND user_id = ?', [Number(params.id), user.id])
  return json({ ok: true })
}

// ─── lists ──────────────────────────────────────────────────────────────────

function listLists(req) {
  const user = requireUser(req)
  const rows = all(
    `SELECT l.*, (SELECT COUNT(*) FROM lead_list_items i WHERE i.list_id = l.id) AS item_count
     FROM lead_lists l WHERE l.user_id = ? ORDER BY l.id DESC`,
    [user.id],
  )
  return json({ lists: rows.map((l) => ({ id: l.id, name: l.name, itemCount: l.item_count, createdAt: l.created_at })) })
}

async function createList(req) {
  assertSameOrigin(req)
  const user = requireUser(req)
  assertFeature(user, 'lists', 'Growth')
  const body = await readJson(req)
  const name = str(body.name, { max: 60, required: true, field: 'List name' })
  const inserted = run('INSERT INTO lead_lists (user_id, name, created_at) VALUES (?, ?, ?)', [user.id, name, now()])
  return json({ id: Number(inserted.lastInsertRowid), name, itemCount: 0 }, 201)
}

async function renameList(req, params) {
  assertSameOrigin(req)
  const user = requireUser(req)
  const body = await readJson(req)
  const name = str(body.name, { max: 60, required: true, field: 'List name' })
  run('UPDATE lead_lists SET name = ? WHERE id = ? AND user_id = ?', [name, Number(params.id), user.id])
  return json({ ok: true })
}

function deleteList(req, params) {
  assertSameOrigin(req)
  const user = requireUser(req)
  run('DELETE FROM lead_lists WHERE id = ? AND user_id = ?', [Number(params.id), user.id])
  return json({ ok: true })
}

async function addToList(req, params) {
  assertSameOrigin(req)
  const user = requireUser(req)
  assertFeature(user, 'lists', 'Growth')
  const listId = Number(params.id)
  const list = get('SELECT id FROM lead_lists WHERE id = ? AND user_id = ?', [listId, user.id])
  if (!list) throw new HttpError(404, 'List not found')
  const body = await readJson(req)
  const ids = idList(body.savedIds, 500)
  let added = 0
  for (const id of ids) {
    const owns = get('SELECT id FROM saved_leads WHERE id = ? AND user_id = ?', [id, user.id])
    if (!owns) continue
    const res = run('INSERT OR IGNORE INTO lead_list_items (list_id, saved_lead_id) VALUES (?, ?)', [listId, id])
    added += res.changes
  }
  return json({ added })
}

function removeFromList(req, params) {
  assertSameOrigin(req)
  const user = requireUser(req)
  const list = get('SELECT id FROM lead_lists WHERE id = ? AND user_id = ?', [Number(params.id), user.id])
  if (!list) throw new HttpError(404, 'List not found')
  run('DELETE FROM lead_list_items WHERE list_id = ? AND saved_lead_id = ?', [list.id, Number(params.savedId)])
  return json({ ok: true })
}

// ─── exports ────────────────────────────────────────────────────────────────

function collectionFor(user, body) {
  const scope = body.scope === 'list' ? 'list' : body.scope === 'saved' ? 'saved' : 'search'
  const filters = parseFilters(body.filters)

  if (scope === 'search') {
    const searchId = Number(body.searchId)
    const search = get('SELECT * FROM searches WHERE id = ? AND user_id = ?', [searchId, user.id])
    if (!search) throw new HttpError(404, 'Search not found')
    const rows = []
    let page = 1
    let pages = 1
    do {
      const chunk = querySearchResults(searchId, { ...filters, page, perPage: 100 })
      rows.push(...chunk.rows)
      pages = chunk.pages
      page += 1
    } while (page <= pages)
    const ids = idList(body.businessIds, 500)
    const selected = ids.length ? rows.filter((row) => ids.includes(row.id)) : rows
    return { scope, label: search.label, rows: selected, leads: selected }
  }

  if (scope === 'list') {
    const listId = Number(body.listId)
    const list = get('SELECT * FROM lead_lists WHERE id = ? AND user_id = ?', [listId, user.id])
    if (!list) throw new HttpError(404, 'List not found')
    const rows = all(
      `SELECT sl.id AS saved_id, sl.status, sl.created_at, sl.updated_at, b.*
       FROM lead_list_items i JOIN saved_leads sl ON sl.id = i.saved_lead_id
       JOIN businesses b ON b.id = sl.business_id
       WHERE i.list_id = ? AND sl.user_id = ? ORDER BY sl.updated_at DESC`,
      [listId, user.id],
    )
    return { scope, label: list.name, rows, leads: rows.map((r) => leadRow(r)) }
  }

  const ids = idList(body.savedIds, 500)
  const params = [user.id]
  let sql = `SELECT sl.id AS saved_id, sl.status, sl.created_at, sl.updated_at, b.*
             FROM saved_leads sl JOIN businesses b ON b.id = sl.business_id WHERE sl.user_id = ?`
  if (ids.length) {
    sql += ` AND sl.id IN (${ids.map(() => '?').join(',')})`
    params.push(...ids)
  }
  const rows = all(`${sql} ORDER BY sl.updated_at DESC`, params)
  return { scope, label: 'Saved leads', rows, leads: rows.map((r) => leadRow(r)) }
}

async function createExport(req) {
  assertSameOrigin(req)
  const user = requireUser(req)
  const body = await readJson(req)
  const format = body.format === 'xlsx' ? 'xlsx' : 'csv'
  if (format === 'xlsx') assertFeature(user, 'xlsx', 'Growth')
  if (body.scope === 'list') assertFeature(user, 'lists', 'Growth')

  const { scope, label, leads } = collectionFor(user, body)
  if (!leads.length) throw new HttpError(409, 'There is nothing to export for this selection.')

  // Only rows whose data provider permits commercial export may leave the system.
  const exportable = leads.filter((lead) => allowsExport(lead.source))
  const blocked = leads.length - exportable.length
  if (!exportable.length) {
    throw new HttpError(409, 'The selected records come from a provider that does not permit commercial export (demo data). Connect a live data source to export.', {
      code: 'export_not_permitted',
      blocked,
    })
  }

  const rows = toRows(exportable)
  const stamp = new Date().toISOString().slice(0, 10)
  const filename = `leadatlas-${slug(label)}-${stamp}.${format}`
  const payload = format === 'xlsx' ? toXlsx(rows) : toCsv(rows)

  run(
    'INSERT INTO exports (user_id, format, scope, scope_label, leads_count, filename, provider, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    [user.id, format, scope, label, exportable.length, filename, exportable[0]?.source || null, now()],
  )

  const contentType =
    format === 'xlsx'
      ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      : 'text/csv; charset=utf-8'

  return new Response(payload, {
    headers: {
      'Content-Type': contentType,
      'Content-Disposition': `attachment; filename="${filename}"`,
      'X-Export-Count': String(exportable.length),
      'X-Export-Skipped': String(blocked),
      'Cache-Control': 'no-store',
    },
  })
}

function exportHistory(req) {
  const user = requireUser(req)
  const rows = all('SELECT * FROM exports WHERE user_id = ? ORDER BY id DESC LIMIT 100', [user.id])
  return json({
    exports: rows.map((e) => ({
      id: e.id, format: e.format, scope: e.scope, scopeLabel: e.scope_label, leadsCount: e.leads_count,
      filename: e.filename, createdAt: e.created_at, provider: e.provider,
    })),
  })
}

// ─── billing ────────────────────────────────────────────────────────────────

function billing(req) {
  const user = requireUser(req)
  const ledger = all('SELECT * FROM credit_ledger WHERE user_id = ? ORDER BY id DESC LIMIT 25', [user.id])
  return json({
    plan: planPayload(user),
    plans: PLAN_LIST,
    subscription: userSubscription(user.id),
    credits: {
      remaining: user.credits_remaining,
      included: PLANS[user.plan]?.credits || 0,
    },
    ledger: ledger.map((l) => ({ id: l.id, delta: l.delta, reason: l.reason, createdAt: l.created_at })),
    payment: paymentStatus(),
  })
}

async function checkout(req) {
  assertSameOrigin(req)
  const user = requireUser(req)
  const body = await readJson(req)
  const planId = str(body.plan, { max: 20, required: true, field: 'Plan' })
  if (!PLANS[planId]) throw new HttpError(400, 'Unknown plan')

  const payment = paymentStatus()
  if (!payment.configured) {
    // No payment is simulated: the request is refused with the exact configuration needed.
    return json(
      {
        status: 'pending_configuration',
        plan: planId,
        message:
          'Billing is not connected yet. No payment has been taken and no plan was changed. Add the payment provider credentials on the server to enable checkout.',
        requiredEnv: payment.missing,
      },
      503,
    )
  }
  throw new HttpError(501, 'Checkout session creation is not implemented for the configured provider yet.')
}

// ─── meta ───────────────────────────────────────────────────────────────────

function meta() {
  return json({
    categories: CATEGORIES,
    plans: PLAN_LIST,
    providers: providerStatus(),
    payment: paymentStatus(),
    defaultProvider: process.env.DATA_PROVIDER || 'auto',
    attribution: 'Business data from OpenStreetMap is © OpenStreetMap contributors, available under the ODbL 1.0 licence.',
  })
}

// ─── router ─────────────────────────────────────────────────────────────────

const routes = []
const route = (method, pattern, handler) => routes.push({ method, pattern, handler, parts: pattern.split('/').filter(Boolean) })

route('GET', '/api/auth/me', (req) => me(req))
route('POST', '/api/auth/signup', signup)
route('POST', '/api/auth/login', login)
route('POST', '/api/auth/logout', logout)
route('POST', '/api/auth/forgot', forgotPassword)
route('POST', '/api/auth/reset', resetPassword)
route('PATCH', '/api/profile', updateProfile)
route('POST', '/api/profile/password', changePassword)

route('GET', '/api/meta', meta)
route('GET', '/api/geo/countries', () => json({ countries: locationIndex() }))
route('GET', '/api/dashboard', dashboard)

route('POST', '/api/search', createSearch)
route('GET', '/api/searches', searchHistory)
route('GET', '/api/searches/:id/results', searchResults)
route('DELETE', '/api/searches/:id', deleteSearch)

route('GET', '/api/businesses/:id', businessDetail)
route('POST', '/api/businesses/:id/verify', checkWebsite)
route('POST', '/api/businesses/:id/refresh-source', refreshSource)

route('POST', '/api/saved', saveLeads)
route('GET', '/api/saved', listSaved)
route('POST', '/api/saved/bulk-delete', bulkDeleteSaved)
route('PATCH', '/api/saved/:id', updateSaved)
route('DELETE', '/api/saved/:id', deleteSaved)
route('POST', '/api/saved/:id/notes', addNote)
route('DELETE', '/api/notes/:id', deleteNote)

route('GET', '/api/lists', listLists)
route('POST', '/api/lists', createList)
route('PATCH', '/api/lists/:id', renameList)
route('DELETE', '/api/lists/:id', deleteList)
route('POST', '/api/lists/:id/items', addToList)
route('DELETE', '/api/lists/:id/items/:savedId', removeFromList)

route('POST', '/api/exports', createExport)
route('GET', '/api/exports', exportHistory)

route('GET', '/api/billing', billing)
route('POST', '/api/billing/checkout', checkout)

function matchRoute(method, pathname) {
  const parts = pathname.split('/').filter(Boolean)
  for (const r of routes) {
    if (r.method !== method || r.parts.length !== parts.length) continue
    const params = {}
    let ok = true
    for (let i = 0; i < r.parts.length; i++) {
      const p = r.parts[i]
      if (p.startsWith(':')) params[p.slice(1)] = decodeURIComponent(parts[i])
      else if (p !== parts[i]) { ok = false; break }
    }
    if (ok) return { handler: r.handler, params }
  }
  return null
}

const DIST = join(import.meta.dir, '..', 'dist')

async function serveStatic(pathname) {
  if (!existsSync(DIST)) {
    return new Response(
      'FindThem API is running. Build the frontend with `npm run build`, or open the Vite dev server at http://127.0.0.1:5173.',
      { status: 200, headers: { 'Content-Type': 'text/plain; charset=utf-8' } },
    )
  }
  const clean = pathname.replace(/^\/+/, '')
  const candidate = join(DIST, clean)
  const file = existsSync(candidate) && !candidate.includes('..') ? Bun.file(candidate) : Bun.file(join(DIST, 'index.html'))
  return new Response(file)
}

const server = Bun.serve({
  port: PORT,
  hostname: HOST,
  async fetch(req) {
    const url = new URL(req.url)
    const cors = corsHeaders(req)
    if (req.method === 'OPTIONS' && cors['Access-Control-Allow-Origin']) {
      return new Response(null, { status: 204, headers: cors })
    }
    if (url.pathname.startsWith('/api/')) {
      const matched = matchRoute(req.method, url.pathname)
      if (!matched) return json({ error: 'Not found' }, 404, cors)
      try {
        const response = await matched.handler(req, matched.params)
        for (const [key, value] of Object.entries(cors)) {
          if (!response.headers.has(key)) response.headers.set(key, value)
        }
        return response
      } catch (err) {
        if (err instanceof HttpError) {
          return json({ error: err.message, ...err.extra }, err.status, cors)
        }
        console.error('[findthem]', req.method, url.pathname, err)
        return json({ error: 'Something went wrong on the server. Please try again.' }, 500, cors)
      }
    }
    return serveStatic(url.pathname)
  },
})

console.log(`FindThem API on http://${HOST}:${server.port}  (data provider: ${process.env.DATA_PROVIDER || 'auto'})`)
console.log(`SQLite database: ${process.env.DATABASE_PATH || join(import.meta.dir, '..', 'data', 'leadatlas.db')}`)

db.exec('PRAGMA optimize;')
