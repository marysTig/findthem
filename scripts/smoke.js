// End-to-end API smoke test. Run with the server already listening:
//   bun run scripts/smoke.js
const BASE = process.env.BASE_URL || 'http://127.0.0.1:8787'

let cookie = ''
let failures = 0
const results = []

function ok(name, condition, detail = '') {
  results.push({ name, pass: !!condition, detail })
  if (!condition) failures += 1
  console.log(`${condition ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`)
}

async function call(method, path, body, { expect, as: asCookie } = {}) {
  const headers = { Origin: BASE }
  const useCookie = asCookie === undefined ? cookie : asCookie
  if (useCookie) headers.Cookie = useCookie
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  const res = await fetch(BASE + path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const setCookie = res.headers.get('set-cookie')
  const type = res.headers.get('content-type') || ''
  const data = type.includes('json') ? await res.json().catch(() => ({})) : await res.text()
  if (expect && res.status !== expect) {
    ok(`${method} ${path} → ${expect}`, false, `got ${res.status}: ${JSON.stringify(data).slice(0, 200)}`)
  }
  return { status: res.status, data, setCookie, headers: res.headers }
}

const stamp = Date.now()
const emailA = `smoke.owner.${stamp}@leadatlas.test`
const emailB = `smoke.other.${stamp}@leadatlas.test`

// 1. public metadata
const meta = await call('GET', '/api/meta', undefined, { expect: 200 })
ok('meta exposes categories', (meta.data.categories || []).length >= 11, `${meta.data.categories?.length} categories`)
ok('meta exposes providers', (meta.data.providers || []).length >= 3)
ok('live provider is configured', (meta.data.providers || []).some((p) => p.id === 'photon' && p.configured))
ok('billing reported as pending', meta.data.payment?.configured === false, meta.data.payment?.missing?.join(','))

// 2. protected route needs auth
const anon = await call('GET', '/api/dashboard')
ok('dashboard requires auth', anon.status === 401, `status ${anon.status}`)

// 3. signup / me
const signup = await call('POST', '/api/auth/signup', {
  fullName: 'Smoke Owner',
  email: emailA,
  password: 'Sup3rSecret!',
  company: 'Smoke Ltd',
  country: 'France',
}, { expect: 201 })
cookie = (signup.setCookie || '').split(';')[0]
ok('signup returns session cookie', cookie.startsWith('la_sid='))
ok('signup gives trial credits', signup.data.user?.creditsRemaining > 0, `${signup.data.user?.creditsRemaining}`)

const me = await call('GET', '/api/auth/me', undefined, { expect: 200 })
ok('me returns the user', me.data.user?.email === emailA)

// 4. duplicate signup rejected
const dup = await call('POST', '/api/auth/signup', { fullName: 'Dup', email: emailA, password: 'Sup3rSecret!' })
ok('duplicate email rejected', dup.status === 409, `status ${dup.status}`)

// 5. search (live provider with demo fallback)
const search = await call('POST', '/api/search', {
  country: 'France',
  cities: ['Paris'],
  categories: ['restaurants'],
  filters: {},
  limit: 10,
}, { expect: 200 })
ok('search returns a searchId', !!search.data.searchId, `provider ${search.data.provider} / mode ${search.data.mode}`)
ok('search returns rows', (search.data.resultsCount || 0) > 0, `${search.data.resultsCount} rows`)

const searchId = search.data.searchId
const resultsPage = await call('GET', `/api/searches/${searchId}/results?page=1&perPage=5&sort=score&dir=desc`, undefined, { expect: 200 })
ok('results pagination works', resultsPage.data.rows.length > 0 && resultsPage.data.perPage === 5, `${resultsPage.data.rows.length} of ${resultsPage.data.total}`)

const lead = resultsPage.data.rows[0]
ok('lead has source + verification metadata', !!lead.source && !!lead.verificationStatus, `${lead.source} / ${lead.verificationStatus}`)
ok('lead carries a quality score 0-100', lead.qualityScore >= 0 && lead.qualityScore <= 100, `score ${lead.qualityScore}`)
ok('demo leads are labelled', lead.isDemo === (lead.source === 'demo'))

const detail = await call('GET', `/api/businesses/${lead.id}`, undefined, { expect: 200 })
ok('lead detail explains the score', (detail.data.lead.scoreBreakdown || []).length === 7, `${detail.data.lead.scoreBreakdown?.length} factors`)

// 6. filters
const refresh = await call('POST', `/api/businesses/${lead.id}/refresh-source`, {})
if (search.data.mode === 'live') {
  ok('live lead can be refreshed from its source', refresh.status === 200, (refresh.data.note || '').slice(0, 70))
} else {
  ok('demo leads have no source to refresh', refresh.status === 400, `status ${refresh.status}`)
}

const filtered = await call('GET', `/api/searches/${searchId}/results?hasWebsite=yes&perPage=5`, undefined, { expect: 200 })
ok('website filter returns only leads with websites', filtered.data.rows.every((r) => !!r.website))

// 7. save + CRM
const saved = await call('POST', '/api/saved', { businessIds: [lead.id] }, { expect: 200 })
ok('lead can be saved', saved.data.added === 1, `added ${saved.data.added}`)

const savedList = await call('GET', '/api/saved', undefined, { expect: 200 })
const savedRow = savedList.data.rows[0]
ok('saved list contains the lead', savedList.data.total === 1 && savedRow?.lead.id === lead.id)

const status = await call('PATCH', `/api/saved/${savedRow.savedId}`, { status: 'contacted' }, { expect: 200 })
ok('status can be updated', status.data.status === 'contacted')

const note = await call('POST', `/api/saved/${savedRow.savedId}/notes`, { body: 'Called the owner, asked for a callback.' }, { expect: 200 })
ok('private note stored', (note.data.notes || []).length === 1)

const list = await call('POST', '/api/lists', { name: 'Smoke test list' }, { expect: 201 })
const listAdd = await call('POST', `/api/lists/${list.data.id}/items`, { savedIds: [savedRow.savedId] }, { expect: 200 })
ok('lead added to a list', listAdd.data.added === 1)

// 8. exports
const csv = await call('POST', '/api/exports', { format: 'csv', scope: 'saved' })
const xlsx = await call('POST', '/api/exports', { format: 'xlsx', scope: 'saved' })
const csvText = String(csv.data)
ok('CSV export succeeds', csv.status === 200 && csvText.includes('Business name'), `status ${csv.status}`)
ok('CSV carries source + attribution columns', csvText.includes('Source licence') && csvText.includes('Data type'))
if (search.data.mode === 'demo') ok('demo rows are marked in the file', csvText.includes('DEMO SAMPLE'))
ok('XLSX export succeeds', xlsx.status === 200, `status ${xlsx.status}`)

const history = await call('GET', '/api/exports', undefined, { expect: 200 })
ok('export history readable', Array.isArray(history.data.exports))

// 9. cross-user isolation
const other = await call('POST', '/api/auth/signup', { fullName: 'Other User', email: emailB, password: 'Sup3rSecret!' }, { expect: 201 })
const otherCookie = (other.setCookie || '').split(';')[0]
const otherSaved = await call('GET', '/api/saved', undefined, { expect: 200, as: otherCookie })
ok("second user sees no other user's leads", otherSaved.data.total === 0, `total ${otherSaved.data.total}`)
const crossPatch = await call('PATCH', `/api/saved/${savedRow.savedId}`, { status: 'converted' }, { as: otherCookie })
ok("second user cannot modify another user's lead", crossPatch.status === 404, `status ${crossPatch.status}`)
const otherList = await call('GET', '/api/lists', undefined, { expect: 200, as: otherCookie })
ok("lists are isolated per user", otherList.data.lists.length === 0)

// 10. password reset flow
const signupCookieBeforeReset = cookie
const forgot = await call('POST', '/api/auth/forgot', { email: emailA }, { expect: 200 })
ok('reset link generated', !!forgot.data.resetUrl || forgot.data.delivery === 'email', forgot.data.delivery)
if (forgot.data.resetUrl) {
  const token = new URL(BASE + forgot.data.resetUrl).searchParams.get('token')
  const reset = await call('POST', '/api/auth/reset', { token, password: 'NewSecret123!' }, { expect: 200 })
  ok('password reset accepted', reset.status === 200)
  const relogin = await call('POST', '/api/auth/login', { email: emailA, password: 'NewSecret123!' }, { expect: 200 })
  ok('login with new password works', relogin.status === 200)
  // the reset revoked every session, so the old cookie must be replaced
  cookie = (relogin.setCookie || '').split(';')[0]
  const afterReset = await call('GET', '/api/auth/me', undefined, { expect: 200, as: signupCookieBeforeReset })
  ok('session revoked after password reset', afterReset.data.user === null, `user ${afterReset.data.user?.email || 'none'}`)
}

// 11. billing pending
const checkout = await call('POST', '/api/billing/checkout', { plan: 'growth' })
ok('checkout refused while unconfigured', checkout.status === 503 && checkout.data.status === 'pending_configuration', `status ${checkout.status}`)
ok('checkout lists required env vars', (checkout.data.requiredEnv || []).length >= 2, (checkout.data.requiredEnv || []).join(','))

// 12. plan gating (Pro trial allows CRM; verify feature flags are exposed)
const billing = await call('GET', '/api/billing', undefined, { expect: 200 })
ok('billing exposes plan limits', typeof billing.data.plan.limits.advancedFilters === 'boolean')

// 13. logout
await call('POST', '/api/auth/logout', {}, { expect: 200 })
const afterLogout = await call('GET', '/api/dashboard')
ok('logout invalidates the session', afterLogout.status === 401, `status ${afterLogout.status}`)

console.log(`\n${results.filter((r) => r.pass).length}/${results.length} checks passed`)
process.exit(failures ? 1 : 0)
