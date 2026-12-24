// Freebuff Sites worker for the official AGENT FOX site.
//
// Root and /app/*: the web app (single-page app, login required), with index.html fallback.
// Downloads: the Windows installer lives in the site's R2 bucket (FILES) and is
// streamed with HTTP Range support so downloads stay resumable.

const INSTALLER_NAME = 'AGENT FOX-Setup-1.0.0.exe'
const INSTALLER_KEY = `downloads/${INSTALLER_NAME}`
const INSTALLER_TYPE = 'application/vnd.microsoft.portable-executable'

// The installer name carries the app version, so each release gets its own key.
const isInstallerKey = (key) => /^downloads\/[A-Za-z0-9._ -]+\.exe$/.test(String(key || ''))

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  })

function parseRange(header, size) {
  const match = /^bytes=(\d*)-(\d*)$/.exec(String(header || '').trim())
  if (!match) return null
  const [, rawStart, rawEnd] = match
  let start
  let end
  if (rawStart === '') {
    const suffix = Number(rawEnd)
    if (!Number.isFinite(suffix) || suffix <= 0) return null
    start = Math.max(0, size - suffix)
    end = size - 1
  } else {
    start = Number(rawStart)
    end = rawEnd === '' ? size - 1 : Number(rawEnd)
  }
  if (!Number.isFinite(start) || !Number.isFinite(end)) return null
  if (start > end || start >= size) return 'unsatisfiable'
  return { start, end: Math.min(end, size - 1) }
}

async function serveInstaller(request, env, key = INSTALLER_KEY, name = INSTALLER_NAME) {
  if (!env.FILES) {
    return new Response('Installer storage is not configured', {
      status: 503,
      headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
    })
  }
  const head = await env.FILES.head(key)
  if (!head) {
    return new Response('Installer not uploaded yet', {
      status: 404,
      headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
    })
  }

  const size = head.size
  const headers = {
    'Content-Type': INSTALLER_TYPE,
    'Content-Disposition': `attachment; filename="${name}"`,
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'public, max-age=300',
    ETag: head.httpEtag,
  }

  let status = 200
  let start = 0
  let end = size - 1

  const requested = request.headers.get('range')
  if (requested) {
    const parsed = parseRange(requested, size)
    if (parsed === 'unsatisfiable') {
      return new Response('Range not satisfiable', {
        status: 416,
        headers: { 'Content-Range': `bytes */${size}` },
      })
    }
    if (parsed) {
      status = 206
      start = parsed.start
      end = parsed.end
      headers['Content-Range'] = `bytes ${start}-${end}/${size}`
    }
  }

  const length = end - start + 1
  headers['Content-Length'] = String(length)

  if (request.method === 'HEAD') return new Response(null, { status, headers })

  const object = await env.FILES.get(key, { range: { offset: start, length } })
  if (!object) return new Response('Installer not uploaded yet', { status: 404 })

  return new Response(object.body, { status, headers })
}

async function handleUpload(request, env, url) {
  if (!env.UPLOAD_TOKEN) return json({ error: 'upload disabled: UPLOAD_TOKEN is not set' }, 503)
  const auth = request.headers.get('authorization') || ''
  if (auth !== `Bearer ${env.UPLOAD_TOKEN}`) return json({ error: 'unauthorized' }, 401)
  if (!env.FILES) return json({ error: 'FILES binding missing' }, 503)

  const action = url.pathname.slice('/__upload/'.length)

  const key = url.searchParams.get('key') || INSTALLER_KEY
  if (!isInstallerKey(key)) return json({ error: 'invalid installer key' }, 400)
  const name = key.split('/').pop()

  if (action === 'begin' && request.method === 'POST') {
    const upload = await env.FILES.createMultipartUpload(key, {
      httpMetadata: {
        contentType: INSTALLER_TYPE,
        contentDisposition: `attachment; filename="${name}"`,
      },
    })
    return json({ key: upload.key, uploadId: upload.uploadId })
  }

  if (action === 'part' && request.method === 'PUT') {
    const uploadId = url.searchParams.get('uploadId')
    const partNumber = Number(url.searchParams.get('partNumber'))
    if (!uploadId || !Number.isInteger(partNumber) || partNumber < 1) {
      return json({ error: 'uploadId and partNumber are required' }, 400)
    }
    const upload = env.FILES.resumeMultipartUpload(key, uploadId)
    const part = await upload.uploadPart(partNumber, request.body)
    return json({ partNumber: part.partNumber, etag: part.etag })
  }

  if (action === 'complete' && request.method === 'POST') {
    const uploadId = url.searchParams.get('uploadId')
    if (!uploadId) return json({ error: 'uploadId is required' }, 400)
    const body = await request.json().catch(() => null)
    const parts = body && Array.isArray(body.parts) ? body.parts : null
    if (!parts || parts.length === 0) return json({ error: 'parts are required' }, 400)
    const upload = env.FILES.resumeMultipartUpload(key, uploadId)
    const object = await upload.complete(parts)
    return json({ key: object.key, size: object.size, etag: object.httpEtag })
  }

  return json({ error: 'unknown upload action' }, 404)
}

// Google Places proxy: the API key stays on the server as the secret
// GOOGLE_PLACES_API_KEY, so it never reaches the browser.
const PLACES_SEARCH_URL = 'https://places.googleapis.com/v1/places:searchText'
const PLACES_FIELDS = [
  'id',
  'displayName',
  'formattedAddress',
  'addressComponents',
  'location',
  'nationalPhoneNumber',
  'internationalPhoneNumber',
  'websiteUri',
  'googleMapsUri',
  'rating',
  'userRatingCount',
  'businessStatus',
  'primaryTypeDisplayName',
].map((f) => `places.${f}`).join(',')

function sameOrigin(request, url) {
  const origin = request.headers.get('origin')
  if (origin) {
    try {
      return new URL(origin).host === url.host
    } catch {
      return false
    }
  }
  const referer = request.headers.get('referer')
  if (referer) {
    try {
      return new URL(referer).host === url.host
    } catch {
      return false
    }
  }
  return false
}

async function handleWebsiteEmail(request, env, url) {
  if (request.method !== 'POST') return json({ error: 'method not allowed' }, 405);
  if (!sameOrigin(request, url) && request.headers.get('x-agent-fox-client') !== 'desktop') {
    return json({ error: 'forbidden' }, 403);
  }
  let input;
  try { input = await request.json(); } catch { return json({ error: 'invalid JSON' }, 400); }
  const rawUrl = String(input?.url || '').trim();
  let parsed;
  try { parsed = new URL(rawUrl); } catch { return json({ email: null }); }
  if (!/^https?:$/.test(parsed.protocol)) return json({ email: null });

  const host = parsed.hostname;
  const candidates = [parsed.href];
  try { candidates.push(new URL('/contact', parsed.origin).href); } catch {}
  try { candidates.push(new URL('/contact-us', parsed.origin).href); } catch {}

  const emailRe = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
  const mailtoEmails = [];
  const regexEmails = [];
  for (const u of candidates) {
    try {
      const res = await fetch(u, { signal: AbortSignal.timeout(8000), redirect: 'follow' });
      if (!res.ok) continue;
      const html = await res.text();
      const mailtoRe = /mailto:([^"'\s<>?]+)/gi;
      let m;
      while ((m = mailtoRe.exec(html)) !== null) {
        const e = decodeURIComponent(m[1].split('?')[0]).trim().toLowerCase();
        emailRe.lastIndex = 0;
        if (emailRe.test(e)) mailtoEmails.push(e);
        emailRe.lastIndex = 0;
      }
      const matches = html.match(emailRe) || [];
      for (const e of matches) regexEmails.push(e.toLowerCase());
    } catch {}
    if (mailtoEmails.length) break;
  }

  const hostDomain = host.replace(/^www\./, '');
  const isPlaceholder = (e) => /example\.(com|org)|test@|noreply@|no-reply@|sentry\.io/i.test(e);
  let chosen = null;
  for (const e of mailtoEmails) {
    const domain = e.split('@')[1] || '';
    if ((domain === hostDomain || domain.endsWith('.' + hostDomain)) && !isPlaceholder(e)) { chosen = e; break; }
  }
  if (!chosen) {
    for (const e of mailtoEmails) {
      if (!isPlaceholder(e)) { chosen = e; break; }
    }
  }
  if (!chosen) {
    for (const e of regexEmails) {
      const domain = e.split('@')[1] || '';
      if ((domain === hostDomain || domain.endsWith('.' + hostDomain)) && !isPlaceholder(e)) { chosen = e; break; }
    }
  }

  if (chosen && isPlaceholder(chosen)) chosen = null;

  return json({ email: chosen });
}
async function handlePlaces(request, env, url) {
  if (url.pathname === '/api/places/status') {
    return json({ configured: Boolean(env.GOOGLE_PLACES_API_KEY) })
  }
  if (request.method !== 'POST') {
    return json({ error: 'method not allowed' }, 405)
  }
  if (!sameOrigin(request, url) && request.headers.get('x-agent-fox-client') !== 'desktop') {
    return json({ error: 'forbidden' }, 403)
  }
  if (!env.GOOGLE_PLACES_API_KEY) return json({ error: 'places_not_configured' }, 503)

  const raw = await request.text()
  if (raw.length > 4000) return json({ error: 'request too large' }, 413)

  let input
  try {
    input = JSON.parse(raw || '{}')
  } catch {
    return json({ error: 'invalid JSON body' }, 400)
  }

  const body = {
    textQuery: String(input.textQuery || '').slice(0, 300),
    pageSize: Math.min(Math.max(Number(input.pageSize) || 20, 1), 20),
    languageCode: 'en',
  }
  if (!body.textQuery) return json({ error: 'textQuery is required' }, 400)
  if (input.pageToken) body.pageToken = String(input.pageToken).slice(0, 1000)

  const upstream = await fetch(PLACES_SEARCH_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Goog-Api-Key': env.GOOGLE_PLACES_API_KEY,
      'X-Goog-FieldMask': PLACES_FIELDS,
    },
    body: JSON.stringify(body),
  })

  const text = await upstream.text()
  return new Response(text, {
    status: upstream.status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  })
}

// SlickPay payments (CIB / Edahabia cards, Algeria).
// The public key stays on the server as the secret SLICKPAY_PUBLIC_KEY.
// Prices are in DZD (SlickPay works in DZD, minimum 100).
const SLICKPAY_API = 'https://prodapi.slick-pay.com/api/v2'
const SLICKPAY_PLANS = {
  starter: { name: 'Starter', price: 5000, credits: 100 },
  growth: { name: 'Growth', price: 10000, credits: 300 },
  pro: { name: 'Pro', price: 20000, credits: 1000 },
}

function supabaseBase(env) {
  const url = String(env.SUPABASE_URL || '').replace(/\/$/, '')
  const key = env.SUPABASE_SERVICE_ROLE_KEY || ''
  return { url, key }
}

async function supabaseRest(env, path, options = {}) {
  const { url, key } = supabaseBase(env)
  const res = await fetch(`${url}/rest/v1${path}`, {
    ...options,
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  })
  const text = await res.text()
  let data = null
  try {
    data = text ? JSON.parse(text) : null
  } catch {
    data = null
  }
  return { ok: res.ok, status: res.status, data }
}

async function userFromToken(env, token) {
  const { url, key } = supabaseBase(env)
  if (!url || !key || !token) return null
  const res = await fetch(`${url}/auth/v1/user`, {
    headers: { apikey: key, Authorization: `Bearer ${token}` },
  })
  if (!res.ok) return null
  return res.json().catch(() => null)
}

async function slickpayFetch(env, path, options = {}) {
  const key = env.SLICKPAY_PUBLIC_KEY || ''
  if (!key) return { ok: false, status: 503, data: { message: 'SlickPay key is not configured.' } }
  const res = await fetch(`${SLICKPAY_API}${path}`, {
    ...options,
    headers: {
      Accept: 'application/json',
      'User-Agent': 'AGENT-FOX/1.0 (https://agent-fox-web-tw41ao.freebuff.site)',
      Authorization: `Bearer ${key}`,
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
    },
  })
  const text = await res.text()
  let data = null
  try {
    data = text ? JSON.parse(text) : null
  } catch {
    data = null
  }
  return { ok: res.ok, status: res.status, data }
}

// Applies a paid invoice to the user account. Safe to call more than once:
// the invoice number is written in the ledger and checked before any change.
async function applyPaidInvoice(env, invoiceId, userId, planId) {
  const plan = SLICKPAY_PLANS[planId]
  if (!plan || !userId) return { ok: false, reason: 'bad_invoice_meta' }
  const reason = `Plan ${plan.name} activé (SlickPay #${invoiceId})`
  const existing = await supabaseRest(
    env,
    `/credit_ledger?select=id&user_id=eq.${encodeURIComponent(userId)}&reason=eq.${encodeURIComponent(reason)}&limit=1`,
  )
  if (!existing.ok) return { ok: false, reason: 'database_error' }
  if (Array.isArray(existing.data) && existing.data.length > 0) return { ok: true, already: true, plan: planId }

  const profile = await supabaseRest(
    env,
    `/profiles?select=id,credits_remaining&id=eq.${encodeURIComponent(userId)}&limit=1`,
  )
  if (!profile.ok || !Array.isArray(profile.data) || profile.data.length === 0) {
    return { ok: false, reason: 'user_not_found' }
  }
  const previous = Number(profile.data[0].credits_remaining) || 0
  const newBalance = previous + plan.credits
  const delta = plan.credits

  const patch = await supabaseRest(env, `/profiles?id=eq.${encodeURIComponent(userId)}`, {
    method: 'PATCH',
    headers: { Prefer: 'return=minimal' },
    body: JSON.stringify({ plan: planId, plan_status: 'active', credits_remaining: newBalance, trial_ends_at: new Date(Date.now() + 30 * 86400000).toISOString() }),
  })
  if (!patch.ok) return { ok: false, reason: 'database_error' }

  if (delta !== 0) {
    await supabaseRest(env, '/credit_ledger', {
      method: 'POST',
      headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({ user_id: userId, delta, reason }),
    })
  }
  return { ok: true, plan: planId }
}

// Checks the invoice with SlickPay, then applies the plan when it is paid.
async function settleInvoice(env, invoiceId, expectedUserId) {
  const show = await slickpayFetch(env, `/users/invoices/${encodeURIComponent(invoiceId)}`)
  if (!show.ok || !show.data) return { paid: false, error: 'invoice_lookup_failed' }
  const invoice = show.data.data || show.data.invoice || show.data
  if (Number(invoice.completed) !== 1) return { paid: false }
  const meta = invoice.meta_data || {}
  const expectedSig = env.SLICKPAY_WEBHOOK_SIGNATURE || ''
  if (expectedSig && meta.signature !== expectedSig) return { paid: false, error: 'bad_signature' }
  const rows = Array.isArray(meta.webhook_meta_data) ? meta.webhook_meta_data : []
  const info = rows[0] || {}
  const userId = String(info.user_id || '')
  const planId = String(info.plan || '')
  if (!userId || !SLICKPAY_PLANS[planId]) return { paid: false, error: 'bad_invoice_meta' }
  if (expectedUserId && userId !== expectedUserId) return { paid: false, error: 'user_mismatch' }
  const applied = await applyPaidInvoice(env, invoiceId, userId, planId)
  if (!applied.ok) return { paid: false, error: applied.reason }
  return { paid: true, plan: planId }
}

async function handleSlickPay(request, env, url) {
  if (request.method !== 'POST') return json({ error: 'method not allowed' }, 405)
  const raw = await request.text()
  if (raw.length > 8000) return json({ error: 'request too large' }, 413)
  let body
  try {
    body = JSON.parse(raw || '{}')
  } catch {
    return json({ error: 'invalid JSON body' }, 400)
  }

  if (url.pathname === '/api/slickpay/webhook') {
    // The webhook body is only a trigger: the invoice is always re-read from
    // SlickPay with our key, then checked (paid, signature, user, plan).
    const invoiceId = body.id || body.invoice_id || body.data?.id || body.invoice?.id
    if (!invoiceId) return json({ ok: false, error: 'missing invoice id' }, 400)
    const result = await settleInvoice(env, invoiceId, null)
    return json({ ok: Boolean(result.paid), ...result }, result.paid ? 200 : 200)
  }

  if (!sameOrigin(request, url)) return json({ error: 'forbidden' }, 403)
  const token = String(body.accessToken || '').replace(/^Bearer\s+/i, '')
  const user = await userFromToken(env, token)
  if (!user?.id) return json({ error: 'Authentication required' }, 401)

  if (url.pathname === '/api/slickpay/verify') {
    const invoiceId = String(body.invoiceId || '')
    if (!invoiceId) return json({ error: 'invoiceId is required' }, 400)
    const result = await settleInvoice(env, invoiceId, user.id)
    return json(result)
  }

  if (url.pathname === '/api/slickpay/checkout') {
    if (!env.SLICKPAY_PUBLIC_KEY) return json({ error: 'SlickPay is not configured yet.' }, 503)
    const planId = String(body.plan || '')
    const plan = SLICKPAY_PLANS[planId]
    if (!plan) return json({ error: 'Unknown plan' }, 400)

    const fullName = String(user.user_metadata?.full_name || body.fullName || 'Client AGENT FOX').trim()
    const parts = fullName.split(/\s+/)
    const firstname = parts[0] || 'Client'
    const lastname = parts.slice(1).join(' ') || 'AGENT FOX'
    const origin = url.origin

    const payload = {
      amount: plan.price,
      firstname,
      lastname,
      email: user.email || 'support@findthem.app',
      phone: String(body.phone || user.user_metadata?.phone || '0550000000'),
      address: String(body.address || 'Algérie'),
      note: `AGENT FOX ${plan.name}`,
      items: [{ name: `AGENT FOX ${plan.name} — 1 mois`, price: plan.price, quantity: 1 }],
      url: `${origin}/app/billing?slickpay=return`,
      webhook_url: `${origin}/api/slickpay/webhook`,
      webhook_meta_data: [{ user_id: user.id, plan: planId }],
    }
    if (env.SLICKPAY_WEBHOOK_SIGNATURE) payload.webhook_signature = env.SLICKPAY_WEBHOOK_SIGNATURE

    const created = await slickpayFetch(env, '/users/invoices', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
    const data = created.data || {}
    if (!created.ok || Number(data.success) !== 1 || !data.url) {
      const message = data.message || (Array.isArray(data.errors) ? data.errors.join(' ') : '') || 'SlickPay refused the payment request.'
      return json({ error: message }, 502)
    }
    return json({ id: data.id, url: data.url, amount: plan.price, currency: 'DZD' })
  }

  return json({ error: 'not found' }, 404)
}

async function serveAsset(request, env, url) {
  const pathname = url.pathname
  const last = pathname.split('/').pop() || ''
  const hasExtension = /\.[a-z0-9]+$/i.test(last)

  // App routes (e.g. /app/affiliate) have no file on disk. Asking ASSETS for
  // them first makes Cloudflare answer a 307 redirect to /app/, which drops
  // the route. Serve the app shell directly for extension-less app paths.
  // Note: fetching '/app/index.html' is itself answered with a 307 to '/app/',
  // so the shell must be requested by its directory URL '/app/'.
  if (!hasExtension && pathname !== '/') {
    return env.ASSETS.fetch(new Request(new URL('/', url), request))
  }

  const response = await env.ASSETS.fetch(request)
  if (response.status !== 404) return response

  return env.ASSETS.fetch(new Request(new URL('/', url), request))
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url)

    // The installer name contains a space, so browsers request it as %20.
    let pathname = url.pathname
    try {
      pathname = decodeURIComponent(url.pathname)
    } catch {
      pathname = url.pathname
    }

    if (pathname.startsWith('/downloads/') && /\.exe$/i.test(pathname)) {
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        return new Response('Method not allowed', { status: 405, headers: { Allow: 'GET, HEAD' } })
      }
      const key = pathname.slice(1)
      if (!isInstallerKey(key)) return new Response('Not found', { status: 404 })
      return serveInstaller(request, env, key, key.split('/').pop())
    }

    if (url.pathname.startsWith('/__upload/')) {
      return handleUpload(request, env, url)
    }

    if (url.pathname === '/api/places/search' || url.pathname === '/api/places/status') {
      return handlePlaces(request, env, url)
    }

    if (url.pathname === '/api/website/email') {
      return handleWebsiteEmail(request, env, url)
    }

    if (
      url.pathname === '/api/slickpay/checkout' ||
      url.pathname === '/api/slickpay/verify' ||
      url.pathname === '/api/slickpay/webhook'
    ) {
      return handleSlickPay(request, env, url)
    }

    return serveAsset(request, env, url)
  },
}