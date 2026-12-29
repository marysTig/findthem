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
const PLACES_DETAILS_URL = 'https://places.googleapis.com/v1/places/'
const PLACE_FIELD_NAMES = [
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
  'types',
]
const PLACES_FIELDS = PLACE_FIELD_NAMES.map((f) => `places.${f}`).join(',')
const PLACES_DETAILS_MASK = PLACE_FIELD_NAMES.join(',')

const rateBuckets = new Map()
function rateLimit(key, limit, windowMs) {
  const now = Date.now()
  const bucket = (rateBuckets.get(key) || []).filter((t) => now - t < windowMs)
  if (bucket.length >= limit) {
    rateBuckets.set(key, bucket)
    return false
  }
  bucket.push(now)
  rateBuckets.set(key, bucket)
  if (rateBuckets.size > 5000) rateBuckets.clear()
  return true
}

function isPrivateHost(host) {
  const h = String(host || '').toLowerCase().replace(/^\[|\]$/g, '')
  if (!h || h === 'localhost' || h.endsWith('.local') || h.endsWith('.internal')) return true
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(h)) {
    const p = h.split('.').map(Number)
    if (p[0] === 0 || p[0] === 10 || p[0] === 127) return true
    if (p[0] === 192 && p[1] === 168) return true
    if (p[0] === 172 && p[1] >= 16 && p[1] <= 31) return true
    if (p[0] === 169 && p[1] === 254) return true
  }
  if (h === '::1' || h.startsWith('fc') || h.startsWith('fd') || h.startsWith('fe80')) return true
  return false
}

async function requireUser(request, env) {
  const auth = request.headers.get('authorization') || ''
  const token = auth.replace(/^Bearer\s+/i, '').trim()
  if (!token) return null
  const user = await userFromToken(env, token)
  return user?.id ? user : null
}

async function fetchLimited(startUrl, maxBytes) {
  let current = startUrl
  for (let hop = 0; hop <= 1; hop += 1) {
    let parsed
    try { parsed = new URL(current) } catch { return null }
    if (!/^https?:$/.test(parsed.protocol) || isPrivateHost(parsed.hostname)) return null
    const res = await fetch(current, { redirect: 'manual', signal: AbortSignal.timeout(8000) })
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get('location')
      if (!loc) return null
      let next
      try { next = new URL(loc, current) } catch { return null }
      if (next.hostname !== parsed.hostname) return null
      current = next.href
      continue
    }
    if (!res.ok) return null
    const declared = Number(res.headers.get('content-length') || 0)
    if (declared > maxBytes) return null
    const body = await res.text()
    return body.slice(0, maxBytes)
  }
  return null
}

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

async function discoverEmail(rawUrl) {
  let parsed
  try { parsed = new URL(String(rawUrl || '').trim()) } catch { return null }
  if (!/^https?:$/.test(parsed.protocol)) return null
  if (isPrivateHost(parsed.hostname)) return null

  const host = parsed.hostname
  const candidates = [parsed.href]
  try { candidates.push(new URL('/contact', parsed.origin).href) } catch {}

  const MAX_BYTES = 512 * 1024
  const emailRe = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g
  const mailtoEmails = []
  const regexEmails = []
  for (const u of candidates) {
    try {
      const html = await fetchLimited(u, MAX_BYTES)
      if (!html) continue
      const mailtoRe = /mailto:([^"'\s<>?]+)/gi
      let m
      while ((m = mailtoRe.exec(html)) !== null) {
        let e = ''
        try { e = decodeURIComponent(m[1].split('?')[0]).trim().toLowerCase() } catch { continue }
        if (/^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(e)) mailtoEmails.push(e)
      }
      const matches = html.match(emailRe) || []
      for (const e of matches) regexEmails.push(e.toLowerCase())
    } catch {}
    if (mailtoEmails.length) break
  }

  const hostDomain = host.replace(/^www\./, '')
  const isPlaceholder = (e) => /example\.(com|org)|test@|noreply@|no-reply@|sentry\.io/i.test(e)
  let chosen = null
  for (const e of mailtoEmails) {
    const domain = e.split('@')[1] || ''
    if ((domain === hostDomain || domain.endsWith('.' + hostDomain)) && !isPlaceholder(e)) { chosen = e; break }
  }
  if (!chosen) {
    for (const e of mailtoEmails) {
      if (!isPlaceholder(e)) { chosen = e; break }
    }
  }
  if (!chosen) {
    for (const e of regexEmails) {
      const domain = e.split('@')[1] || ''
      if ((domain === hostDomain || domain.endsWith('.' + hostDomain)) && !isPlaceholder(e)) { chosen = e; break }
    }
  }
  if (chosen && isPlaceholder(chosen)) chosen = null
  return chosen
}

async function handleWebsiteEmail(request, env, url) {
  if (request.method !== 'POST') return json({ error: 'method not allowed' }, 405)
  const user = await requireUser(request, env)
  if (!user) return json({ error: 'Authentication required' }, 401)
  if (!rateLimit('webmail:' + user.id, 60, 60000)) return json({ error: 'rate limit exceeded' }, 429)

  const raw = await request.text()
  if (raw.length > 4000) return json({ error: 'request too large' }, 413)
  let input
  try { input = JSON.parse(raw || '{}') } catch { return json({ error: 'invalid JSON' }, 400) }
  return json({ email: await discoverEmail(input?.url) })
}

function handlePlacesStatus(env) {
  return json({ configured: Boolean(env.GOOGLE_PLACES_API_KEY) })
}

// ─── lead quality scoring (same rules as src/lib/scoring.js) ────────────────
const FRESH_DAYS = 180

function normalizeScore(v) {
  return String(v || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
}

// Compares a region returned by Google with the region chosen in the form:
// "Algiers" matches "Algiers Province", "Wilaya d'Alger", etc.
function regionKey(v) {
  return normalizeScore(v)
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\b(province|wilaya|governorate|region|state|prefecture|department|district|emirate|oblast|krai|republic|autonomous|municipality|county)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function regionMatches(recordRegion, wantedRegion) {
  if (!recordRegion || !wantedRegion) return true
  const x = regionKey(recordRegion)
  const y = regionKey(wantedRegion)
  if (!x || !y) return true
  return x === y || x.includes(y) || y.includes(x)
}

function daysSince(iso) {
  const then = new Date(iso).getTime()
  if (Number.isNaN(then)) return null
  return Math.max(0, Math.floor((Date.now() - then) / 86400000))
}

function scoreLead(record, ctx = {}) {
  const breakdown = []
  let score = 0
  const add = (label, points, max, detail) => {
    breakdown.push({ label, points, max, detail })
    score += points
  }
  const wantedCats = ctx.categories || []
  const catMatch =
    wantedCats.length === 0 ||
    wantedCats.includes(record.category_key) ||
    (ctx.keyword && String(record.name || '').toLowerCase().includes(String(ctx.keyword).toLowerCase()))
  add(
    'L’entreprise correspond à la catégorie choisie',
    catMatch ? 25 : 0,
    25,
    catMatch
      ? `Classée « ${record.category_label || record.category_key} » dans la catégorie sélectionnée.`
      : 'La catégorie de la fiche ne correspond pas aux catégories demandées.',
  )
  const cityOk = !ctx.city || normalizeScore(record.city) === normalizeScore(ctx.city)
  const regionOk = regionMatches(record.region, ctx.region)
  const countryOk = !ctx.country || normalizeScore(record.country) === normalizeScore(ctx.country)
  const locMatch = cityOk && regionOk && countryOk
  add(
    'L’entreprise correspond au lieu choisi',
    locMatch ? 25 : 0,
    25,
    locMatch
      ? `L’adresse correspond à ${[record.city, record.region, record.country].filter(Boolean).join(', ')}.`
      : 'Le lieu ne correspond pas complètement à la ville / région / pays demandé.',
  )
  const hasWebsite = !!record.website
  add('Site web disponible', hasWebsite ? 10 : 0, 10, hasWebsite ? `Site web enregistré : ${record.website}` : 'Aucun site web publié pour cette entreprise.')
  const reachable = record.verification_status === 'website_reachable'
  add(
    'Site web accessible (vérifié)',
    reachable ? 10 : 0,
    10,
    reachable
      ? 'Le site web a répondu correctement au dernier contrôle.'
      : 'L’accessibilité du site n’a pas été confirmée par un contrôle.',
  )
  add('Téléphone public de l’entreprise', record.phone ? 10 : 0, 10, record.phone ? 'Numéro de téléphone publié à la source.' : 'Aucun téléphone publié à la source.')
  add('Email public de l’entreprise', record.email ? 10 : 0, 10, record.email ? 'Email publié à la source.' : 'Aucun email publié à la source.')
  const days = record.last_verified_at ? daysSince(record.last_verified_at) : null
  const fresh = days !== null && days <= FRESH_DAYS
  add(
    'Informations vérifiées récemment',
    fresh ? 10 : 0,
    10,
    fresh
      ? `Dernière vérification il y a ${days} jour(s) (seuil ${FRESH_DAYS} jours).`
      : 'Aucune vérification dans les 180 derniers jours.',
  )
  return { score: Math.max(0, Math.min(100, score)), breakdown }
}

// ─── server-side search (Google Places in the worker, credits in SQL) ───────
// Stable number for a user + search, used to shift the candidate list so two
// users do not receive the same subset of results.
function poolOffset(userId, label) {
  const text = `${userId}:${label}`
  let h = 2166136261
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

function placeComponent(place, type) {
  const hit = (place.addressComponents || []).find((c) => (c.types || []).includes(type))
  return hit?.longText || hit?.shortText || null
}

function placeToRecord(place, ctx) {
  const cat = ctx.categoryKey || 'custom'
  const closed = place.businessStatus && place.businessStatus !== 'OPERATIONAL'
  const today = new Date().toISOString().slice(0, 10)
  return {
    source: 'google_places',
    source_id: place.id,
    name: place.displayName?.text || '',
    category_key: cat,
    category_label: place.primaryTypeDisplayName?.text || ctx.categoryLabel || cat,
    country: placeComponent(place, 'country') || ctx.country || null,
    region: placeComponent(place, 'administrative_area_level_1') || ctx.region || null,
    city:
      placeComponent(place, 'locality') ||
      placeComponent(place, 'postal_town') ||
      placeComponent(place, 'administrative_area_level_2') ||
      ctx.city ||
      null,
    address: place.formattedAddress || null,
    phone: place.nationalPhoneNumber || place.internationalPhoneNumber || null,
    email: null,
    website: place.websiteUri || null,
    latitude: place.location?.latitude ?? null,
    longitude: place.location?.longitude ?? null,
    source_url: place.googleMapsUri || null,
    verification_status: 'source_verified',
    verification_note: `Read from Google Places on ${today}.${closed ? ` Business status: ${place.businessStatus}.` : ''}`,
    last_verified_at: new Date().toISOString(),
    raw: place,
  }
}

async function searchGooglePlaces(env, { country, region, city, categories, terms, limit }) {
  const place = [city, region, country].filter(Boolean).join(', ')
  if (!place) throw new Error('A city is required for a search')
  const perTerm = Math.min(Math.max(Math.ceil(limit / terms.length), 1), 60)
  const records = []
  const seen = new Set()
  const failures = []

  for (const item of terms) {
    try {
      let pageToken = null
      let fetched = 0
      do {
        const body = { textQuery: `${item.term} in ${place}`, pageSize: 20, languageCode: 'en' }
        if (pageToken) body.pageToken = pageToken
        const res = await fetch(PLACES_SEARCH_URL, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Goog-Api-Key': env.GOOGLE_PLACES_API_KEY,
            'X-Goog-FieldMask': PLACES_FIELDS,
          },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(20000),
        })
        const text = await res.text()
        if (!res.ok) {
          let detail = text
          try { detail = JSON.parse(text)?.error?.message || text } catch {}
          throw new Error(`HTTP ${res.status}: ${String(detail).slice(0, 160)}`)
        }
        const data = JSON.parse(text)
        for (const found of data.places || []) {
          if (!found?.id || seen.has(found.id)) continue
          seen.add(found.id)
          records.push(placeToRecord(found, { country, region, city, categories, categoryKey: item.categoryKey, categoryLabel: item.term }))
          fetched += 1
          if (fetched >= perTerm || records.length >= limit) break
        }
        pageToken = data.nextPageToken || null
      } while (pageToken && fetched < perTerm && records.length < limit)
    } catch (err) {
      failures.push(`${item.term}: ${err.message}`)
    }
    if (records.length >= limit) break
  }

  if (records.length === 0 && failures.length) {
    throw new Error(`Google Places query failed (${failures.join('; ')})`)
  }
  return records
}

async function handleSearch(request, env, url) {
  if (request.method !== 'POST') return json({ error: 'method not allowed' }, 405)
  const user = await requireUser(request, env)
  if (!user) return json({ error: 'Authentication required', message: 'Connexion requise' }, 401)
  if (!env.GOOGLE_PLACES_API_KEY) return json({ error: 'not_configured', message: 'La recherche en direct n’est pas configurée' }, 503)
  if (!rateLimit('search:' + user.id, 20, 60000)) {
    return json({ error: 'rate_limit', message: 'Trop de recherches. Patientez une minute.' }, 429)
  }

  const raw = await request.text()
  if (raw.length > 12000) return json({ error: 'request too large' }, 413)
  let input
  try { input = JSON.parse(raw || '{}') } catch { return json({ error: 'invalid JSON body' }, 400) }

  const profileRes = await supabaseRest(
    env,
    `/profiles?select=*&id=eq.${encodeURIComponent(user.id)}&limit=1`,
  )
  if (!profileRes.ok || !Array.isArray(profileRes.data) || profileRes.data.length === 0) {
    return json({ error: 'profile_not_found' }, 404)
  }
  const profile = profileRes.data[0]
  if (profile.plan_status === 'suspended') {
    return json({ error: 'account_suspended', message: 'Ce compte est suspendu. Contactez le support.' }, 403)
  }
  if (profile.trial_ends_at && new Date(profile.trial_ends_at).getTime() < Date.now()) {
    return json({ error: 'plan_expired', message: 'Votre abonnement a expiré. Renouvelez votre plan pour continuer.' }, 402)
  }
  const credits = Number(profile.credits_remaining || 0)
  if (credits < 5) {
    return json({ error: 'no_credits', message: 'Veuillez charger des crédits pour continuer. Chaque prospect coûte 5 crédits.' }, 402)
  }

  const asString = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '')
  const country = asString(input.country, 100)
  const region = asString(input.region, 100)
  const keyword = asString(input.keyword, 100)
  const customCategory = asString(input.customCategory, 100)
  const cities = (Array.isArray(input.cities) ? input.cities : []).slice(0, 10).map((v) => asString(v, 100)).filter(Boolean)
  const categories = (Array.isArray(input.categories) ? input.categories : []).slice(0, 30).map((v) => asString(v, 120)).filter(Boolean)
  if (!country && !region && !cities.length && !keyword) {
    return json({ error: 'location_required', message: 'Choisissez un lieu (pays, région ou ville) avant de rechercher.' }, 400)
  }
  if (!categories.length && !customCategory && !keyword) {
    return json({ error: 'category_required', message: 'Choisissez au moins une catégorie d’entreprise.' }, 400)
  }

  let terms = (Array.isArray(input.terms) ? input.terms : [])
    .slice(0, 30)
    .map((t) => ({
      term: asString(t?.term, 100),
      categoryKey: asString(t?.categoryKey, 100) || 'custom',
    }))
    .filter((t) => t.term)
  if (!terms.length) {
    const free = customCategory || keyword
    terms = free
      ? [{ term: free, categoryKey: categories[0] || 'custom' }]
      : [{ term: 'entreprises', categoryKey: 'custom' }]
  }

  const planMax = profile.plan === 'pro' ? 500 : profile.plan === 'growth' ? 300 : 100
  const requested = Math.min(Math.max(Number(input.limit) || 25, 1), planMax)
  const affordable = Math.max(1, Math.floor(credits / 5))
  const maxKeep = Math.min(requested, affordable)

  // Advanced filters (Growth and Pro only, same rule as the app).
  const filters = input.filters && typeof input.filters === 'object' ? input.filters : {}
  const fieldFilters = ['hasWebsite', 'hasPhone', 'hasEmail'].some((k) => filters[k] === 'yes' || filters[k] === 'no')
  const minScore = Math.max(0, Math.min(100, Number(filters.minScore) || 0))
  const wantsAdvanced = fieldFilters || minScore > 0
  if (wantsAdvanced && !['growth', 'pro'].includes(profile.plan)) {
    return json({ error: 'plan_required', message: 'Les filtres avancés font partie du plan Growth. Passez au plan Growth pour les débloquer.' }, 403)
  }
  // Read more candidates than needed: each user then gets a different part of
  // the same candidate pool, and filters still leave enough matching leads.
  const fetchLimit = Math.min(maxKeep * (wantsAdvanced ? 3 : 2), 200)

  let records
  try {
    records = await searchGooglePlaces(env, {
      country,
      region,
      city: cities[0] || '',
      categories,
      terms,
      limit: fetchLimit,
    })
  } catch (err) {
    const detail = String(err?.message || err)
    if (/\b429\b|quota|RESOURCE_EXHAUSTED/i.test(detail)) {
      return json(
        { error: 'quota_exceeded', message: 'La limite de recherches quotidienne est atteinte. Réessayez demain.' },
        429,
      )
    }
    return json({ error: 'search_failed', message: detail.slice(0, 200) }, 502)
  }

  // Enrich missing emails from the business website (published emails only).
  // Each site visit is 1 to 4 outgoing requests. Cloudflare limits the number
  // of outgoing requests per search, so we cap the number of sites: a search
  // with many category terms keeps its requests for Google Places itself.
  const enrichSites = Math.max(0, Math.min(8, 14 - terms.length))
  const toEnrich = records.filter((r) => r.website && !r.email).slice(0, enrichSites)
  if (toEnrich.length) {
    let i = 0
    const workers = Array.from({ length: Math.min(4, toEnrich.length) }, async () => {
      while (i < toEnrich.length) {
        const r = toEnrich[i++]
        try {
          const email = await discoverEmail(r.website)
          if (email) r.email = email
        } catch {}
      }
    })
    await Promise.all(workers)
  }

  const placeLabel = [cities[0], region, country].filter(Boolean).join(', ') || 'Monde entier'
  const what = customCategory || terms.map((t) => t.term).join(', ') || (keyword ? `“${keyword}”` : 'Toutes catégories')
  const label = `${what} — ${placeLabel}`.slice(0, 200)

  const scoringCtx = { categories, keyword, country, region, city: cities[0] || '' }
  let rows = records.map((record) => {
    const { score, breakdown } = scoreLead(record, scoringCtx)
    return {
      source: record.source,
      source_id: record.source_id,
      name: record.name,
      category_key: record.category_key || null,
      category_label: record.category_label || null,
      country: record.country || null,
      region: record.region || null,
      city: record.city || null,
      address: record.address || null,
      phone: record.phone || null,
      email: record.email || null,
      website: record.website || null,
      latitude: record.latitude ?? null,
      longitude: record.longitude ?? null,
      source_url: record.source_url || null,
      quality_score: score,
      score_breakdown: breakdown,
      verification_status: record.verification_status || 'unverified',
      verification_note: record.verification_note || null,
      last_verified_at: record.last_verified_at || null,
      raw_json: record.raw || {},
    }
  })

  // Apply the advanced filters before saving: only matching leads are saved
  // and charged. The same filters stay adjustable on the results table.
  if (filters.hasWebsite === 'yes' || filters.hasWebsite === 'no') {
    rows = rows.filter((r) => (filters.hasWebsite === 'yes' ? Boolean(r.website) : !r.website))
  }
  if (filters.hasPhone === 'yes' || filters.hasPhone === 'no') {
    rows = rows.filter((r) => (filters.hasPhone === 'yes' ? Boolean(r.phone) : !r.phone))
  }
  if (filters.hasEmail === 'yes' || filters.hasEmail === 'no') {
    rows = rows.filter((r) => (filters.hasEmail === 'yes' ? Boolean(r.email) : !r.email))
  }
  if (minScore > 0) rows = rows.filter((r) => Number(r.quality_score || 0) >= minScore)

  // Shift the list with the user id: a different user gets a different subset.
  if (rows.length > maxKeep) {
    const offset = poolOffset(user.id, label) % rows.length
    rows = rows.slice(offset).concat(rows.slice(0, offset)).slice(0, maxKeep)
  }

  const note = rows.length
    ? `Données réelles. ${rows.length} fiche(s) d’entreprise trouvée(s) pour « ${placeLabel} ».`
    : `Aucune entreprise trouvée pour « ${placeLabel} ». Essayez une autre catégorie, une ville plus grande, un mot-clé ou des filtres plus larges.`

  const finalized = await supabaseRest(env, '/rpc/finalize_search', {
    method: 'POST',
    body: JSON.stringify({
      p_user_id: user.id,
      p_label: label,
      p_country: country || null,
      p_region: region || null,
      p_cities: cities,
      p_categories: categories,
      p_keyword: keyword || null,
      p_filters: { hasWebsite: filters.hasWebsite || 'any', hasPhone: filters.hasPhone || 'any', hasEmail: filters.hasEmail || 'any', minScore },
      p_provider: 'google_places',
      p_mode: 'live',
      p_notes: note,
      p_businesses: rows,
    }),
  })

  if (!finalized.ok) {
    const msg = String(finalized.data?.message || finalized.data?.error || '')
    if (msg.includes('NO_CREDITS')) {
      return json({ error: 'no_credits', message: 'Veuillez charger des crédits pour continuer. Chaque prospect coûte 5 crédits.' }, 402)
    }
    if (msg.includes('PLAN_EXPIRED')) {
      return json({ error: 'plan_expired', message: 'Votre abonnement a expiré. Renouvelez votre plan pour continuer.' }, 402)
    }
    if (msg.includes('PLAN_LIMIT')) {
      return json({ error: 'plan_limit', message: 'Cette recherche dépasse la limite de votre plan.' }, 403)
    }
    return json({ error: 'finalize_failed', message: msg.slice(0, 200) || 'La recherche n’a pas pu être enregistrée.' }, 500)
  }

  const result = Array.isArray(finalized.data) ? finalized.data[0] : (finalized.data || {})
  return json({
    ok: true,
    searchId: result.search_id ?? null,
    label,
    provider: 'google_places',
    mode: 'live',
    note,
    attribution: 'Données d’entreprises de Google Maps Platform (Google Places API).',
    creditsSpent: Number(result.credits_spent ?? 0),
    resultsCount: Number(result.results_count ?? rows.length),
    creditsRemaining: Number(result.credits_remaining ?? 0),
    truncated: requested > affordable,
  })
}

// ─── lead actions (refresh from source, verify website) ─────────────────────
async function loadOwnedBusiness(env, userId, rawId) {
  const id = Number(rawId)
  if (!Number.isInteger(id) || id <= 0) return { error: 'Prospect introuvable', status: 404 }
  const owned = await supabaseRest(
    env,
    `/saved_leads?select=id&user_id=eq.${encodeURIComponent(userId)}&business_id=eq.${id}&limit=1`,
  )
  if (!owned.ok) return { error: 'Erreur de base de données', status: 500 }
  if (!Array.isArray(owned.data) || owned.data.length === 0) return { error: 'Prospect introuvable', status: 404 }
  const found = await supabaseRest(env, `/businesses?id=eq.${id}&select=*&limit=1`)
  if (!found.ok) return { error: 'Erreur de base de données', status: 500 }
  if (!Array.isArray(found.data) || found.data.length === 0) return { error: 'Prospect introuvable', status: 404 }
  return { business: found.data[0] }
}

async function patchBusiness(env, id, patch) {
  const res = await supabaseRest(env, `/businesses?id=eq.${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { Prefer: 'return=representation' },
    body: JSON.stringify(patch),
  })
  if (!res.ok) return null
  const row = Array.isArray(res.data) ? res.data[0] : res.data
  return row || null
}

async function handleLeads(request, env, url) {
  if (request.method !== 'POST') return json({ error: 'method not allowed' }, 405)
  const user = await requireUser(request, env)
  if (!user) return json({ error: 'Authentication required' }, 401)
  if (!rateLimit('leads:' + user.id, 60, 60000)) return json({ error: 'rate_limit' }, 429)

  const raw = await request.text()
  if (raw.length > 2000) return json({ error: 'request too large' }, 413)
  let body
  try { body = JSON.parse(raw || '{}') } catch { return json({ error: 'invalid JSON' }, 400) }

  const owned = await loadOwnedBusiness(env, user.id, body.businessId)
  if (owned.error) return json({ error: owned.error }, owned.status)
  const business = owned.business

  if (url.pathname === '/api/leads/refresh') {
    if (!['google_places', 'google_maps'].includes(business.source)) {
      return json({ error: 'not_refreshable', message: 'Ce prospect ne vient pas d’une source réelle actualisable' }, 400)
    }
    if (business.source !== 'google_places') {
      return json({ error: 'not_refreshable', message: 'Ce prospect ne peut pas être actualisé sur le serveur' }, 400)
    }
    if (!env.GOOGLE_PLACES_API_KEY) {
      return json({ error: 'not_configured', message: 'La recherche en direct n’est pas configurée' }, 503)
    }
    if (!business.source_id) {
      return json({ error: 'no_source_id', message: 'Ce prospect n’a pas d’identifiant Google place' }, 400)
    }

    let place
    try {
      const res = await fetch(
        `${PLACES_DETAILS_URL}${encodeURIComponent(business.source_id)}?languageCode=en`,
        {
          headers: {
            'X-Goog-Api-Key': env.GOOGLE_PLACES_API_KEY,
            'X-Goog-FieldMask': PLACES_DETAILS_MASK,
          },
          signal: AbortSignal.timeout(20000),
        },
      )
      if (!res.ok) {
        return json({ error: 'source_failed', message: `Échec des détails Google Places (HTTP ${res.status})` }, 502)
      }
      place = await res.json()
    } catch (err) {
      const detail = String(err?.message || err).slice(0, 120)
      return json({ error: 'source_failed', message: `La fiche n’a pas pu être lue pour le moment (${detail})` }, 502)
    }

    const phone = place.nationalPhoneNumber || place.internationalPhoneNumber || null
    const website = place.websiteUri || null
    const address = place.formattedAddress || null
    const city = placeComponent(place, 'locality') || placeComponent(place, 'postal_town') || null
    const found = [phone && 'phone', website && 'website'].filter(Boolean)
    const today = new Date().toISOString().slice(0, 10)
    const note = found.length
      ? `Actualisé le ${today}. Coordonnées publiées : ${found.join(', ')}.`
      : `Actualisé le ${today}. Aucun téléphone ni site web n’est publié pour cette entreprise.`

    const patch = {
      phone: phone || business.phone,
      website: website || business.website,
      address: address || business.address,
      city: city || business.city,
      verification_status: 'source_verified',
      verification_note: note,
      last_verified_at: new Date().toISOString(),
      raw_json: place || {},
    }
    const { score, breakdown } = scoreLead({ ...business, ...patch }, {})
    patch.quality_score = score
    patch.score_breakdown = breakdown

    const updated = await patchBusiness(env, business.id, patch)
    if (!updated) return json({ error: 'update_failed', message: 'La mise à jour n’a pas pu être enregistrée.' }, 500)

    return json({
      ok: true,
      business: updated,
      updated: { phone: patch.phone, email: business.email, website: patch.website, address: patch.address, city: patch.city },
      found,
      note,
      sourceUrl: place.googleMapsUri || business.source_url || null,
      sourceEditedAt: null,
    })
  }

  if (!business.website) {
    return json({ ok: true, checked: false, status: 'no_website', message: 'Aucun site web enregistré pour cette entreprise.' })
  }

  let websiteUrl
  try { websiteUrl = new URL(String(business.website)) } catch { websiteUrl = null }
  if (!websiteUrl || !/^https?:$/.test(websiteUrl.protocol) || isPrivateHost(websiteUrl.hostname)) {
    return json({ error: 'bad_website', message: 'URL de site web non autorisée' }, 400)
  }

  let reachable = false
  let message = ''
  try {
    const res = await fetch(websiteUrl.href, {
      method: 'GET',
      redirect: 'follow',
      signal: AbortSignal.timeout(12000),
    })
    reachable = true
    try { await res.body?.cancel?.() } catch {}
    message = `Le site web a répondu à un contrôle d’accessibilité le ${new Date().toISOString().slice(0, 10)} (le code HTTP n’est pas lisible depuis une autre origine).`
  } catch (err) {
    message = `Le site web n’a pas pu être joint : ${err?.name === 'TimeoutError' ? 'délai dépassé' : String(err?.message || err).slice(0, 120)}.`
  }

  const status = reachable ? 'website_reachable' : 'website_unreachable'
  const { score, breakdown } = scoreLead({ ...business, verification_status: status }, {})
  const updated = await patchBusiness(env, business.id, {
    verification_status: status,
    verification_note: message,
    last_verified_at: new Date().toISOString(),
    quality_score: score,
    score_breakdown: breakdown,
  })
  if (!updated) return json({ error: 'update_failed', message: 'La mise à jour n’a pas pu être enregistrée.' }, 500)

  return json({ ok: true, checked: true, status, httpStatus: null, message, business: updated })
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
  let res
  try {
    res = await fetch(`${url}/rest/v1${path}`, {
      ...options,
      headers: {
        apikey: key,
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
        ...(options.headers || {}),
      },
    })
  } catch {
    return { ok: false, status: 502, data: { message: 'La base de données n’a pas pu être jointe.' } }
  }
  const text = await res.text().catch(() => '')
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
  try {
    const res = await fetch(`${url}/auth/v1/user`, {
      headers: { apikey: key, Authorization: `Bearer ${token}` },
    })
    if (!res.ok) return null
    return await res.json().catch(() => null)
  } catch {
    return null
  }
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

// Applies a paid invoice to the user account through one SQL function.
// The invoice_id is unique in slickpay_invoices, so a replay adds nothing.
async function applyPaidInvoice(env, invoiceId, userId, planId) {
  const plan = SLICKPAY_PLANS[planId]
  if (!plan || !userId) return { ok: false, reason: 'bad_invoice_meta' }
  const reason = `Plan ${plan.name} activé (SlickPay #${invoiceId})`
  const applied = await supabaseRest(env, '/rpc/apply_paid_invoice', {
    method: 'POST',
    headers: { Prefer: 'return=representation' },
    body: JSON.stringify({
      p_invoice_id: String(invoiceId),
      p_user_id: String(userId),
      p_plan: planId,
      p_credits: plan.credits,
      p_reason: reason,
    }),
  })
  if (!applied.ok) return { ok: false, reason: 'database_error' }
  const result = Array.isArray(applied.data) ? applied.data[0] : applied.data
  return { ok: true, already: Boolean(result?.already), plan: planId }
}

// Reads the invoice status from SlickPay's show response.
// The endpoint returns { success, completed, data }, and data can be a JSON
// string or an object, so we accept both shapes and look for completed in both.
function readInvoiceShow(raw) {
  const root = raw && typeof raw === 'object' ? raw : {}
  let inner = root.data ?? root.invoice ?? root
  if (typeof inner === 'string') {
    try {
      inner = JSON.parse(inner)
    } catch {
      inner = {}
    }
  }
  if (!inner || typeof inner !== 'object') inner = {}
  const isTrue = (v) => v === 1 || v === true || v === '1' || v === 'true'
  const completed = isTrue(root.completed) || isTrue(inner.completed) || isTrue(root.paid) || isTrue(inner.paid)
  return { completed, root, inner }
}

// Finds the user and plan in the invoice metadata, when SlickPay echoes it.
function readInvoiceMeta(root, inner) {
  const raws = [inner.meta_data, root.meta_data, root.webhook_meta_data, inner.webhook_meta_data, inner.meta, root.meta]
  for (let rawMeta of raws) {
    let meta = rawMeta
    if (typeof meta === 'string') {
      try {
        meta = JSON.parse(meta)
      } catch {
        continue
      }
    }
    if (!meta || typeof meta !== 'object') continue
    const rows = Array.isArray(meta) ? meta : Array.isArray(meta.webhook_meta_data) ? meta.webhook_meta_data : []
    const info = rows[0]
    if (info && typeof info === 'object' && (info.user_id || info.plan)) {
      return {
        userId: String(info.user_id || ''),
        planId: String(info.plan || ''),
        signature: meta.signature != null ? String(meta.signature) : '',
      }
    }
  }
  return null
}

// Pending invoices are saved at checkout time. This keeps the user and the
// plan on our side, even when SlickPay does not echo the metadata back.
async function savePendingInvoice(env, invoiceId, userId, planId, credits) {
  return supabaseRest(env, '/slickpay_pending', {
    method: 'POST',
    headers: { Prefer: 'resolution=merge-duplicates' },
    body: JSON.stringify({ invoice_id: String(invoiceId), user_id: String(userId), plan: planId, credits }),
  })
}

async function getPendingInvoice(env, invoiceId) {
  const res = await supabaseRest(env, `/slickpay_pending?invoice_id=eq.${encodeURIComponent(String(invoiceId))}&limit=1`)
  if (!res.ok || !Array.isArray(res.data) || !res.data[0]) return null
  const row = res.data[0]
  return { userId: String(row.user_id || ''), planId: String(row.plan || ''), credits: Number(row.credits || 0) }
}

async function listPendingInvoices(env, userId) {
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
  const query = `/slickpay_pending?user_id=eq.${encodeURIComponent(userId)}&created_at=gte.${encodeURIComponent(since)}&order=created_at.desc&limit=10`
  const res = await supabaseRest(env, query)
  return res.ok && Array.isArray(res.data) ? res.data.map((row) => String(row.invoice_id)) : []
}

async function clearPendingInvoice(env, invoiceId) {
  await supabaseRest(env, `/slickpay_pending?invoice_id=eq.${encodeURIComponent(String(invoiceId))}`, { method: 'DELETE' })
}

// Checks the invoice with SlickPay, then applies the plan when it is paid.
async function settleInvoice(env, invoiceId, expectedUserId) {
  const show = await slickpayFetch(env, `/users/invoices/${encodeURIComponent(invoiceId)}`)
  if (!show.ok || !show.data) return { paid: false, error: 'invoice_lookup_failed' }
  const { completed, root, inner } = readInvoiceShow(show.data)
  if (!completed) return { paid: false }
  const meta = readInvoiceMeta(root, inner)
  const pending = await getPendingInvoice(env, invoiceId)
  const expectedSig = env.SLICKPAY_WEBHOOK_SIGNATURE || ''
  if (expectedSig && meta?.signature && meta.signature !== expectedSig) return { paid: false, error: 'bad_signature' }
  const userId = String(meta?.userId || pending?.userId || '')
  const planId = String(meta?.planId || pending?.planId || '')
  if (!userId || !SLICKPAY_PLANS[planId]) return { paid: false, error: 'bad_invoice_meta' }
  if (expectedUserId && userId !== expectedUserId) return { paid: false, error: 'user_mismatch' }
  const plan = SLICKPAY_PLANS[planId]
  const amount = Number(inner.amount ?? root.amount)
  if (Number.isFinite(amount) && amount > 0 && Math.abs(amount - plan.price) > 0.01) {
    return { paid: false, error: 'amount_mismatch' }
  }
  const applied = await applyPaidInvoice(env, invoiceId, userId, planId)
  if (!applied.ok) return { paid: false, error: applied.reason }
  clearPendingInvoice(env, invoiceId).catch(() => {})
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
    if (invoiceId) {
      const result = await settleInvoice(env, invoiceId, user.id)
      return json(result)
    }
    // No invoice id on the return page: check the user's recent pending invoices.
    const ids = await listPendingInvoices(env, user.id)
    for (const id of ids) {
      const result = await settleInvoice(env, id, user.id)
      if (result.paid) return json(result)
    }
    return json({ paid: false })
  }

  if (url.pathname === '/api/slickpay/checkout') {
    if (!env.SLICKPAY_PUBLIC_KEY) return json({ error: 'SlickPay n’est pas encore configuré.' }, 503)
    const planId = String(body.plan || '')
    const plan = SLICKPAY_PLANS[planId]
    if (!plan) return json({ error: 'Plan inconnu' }, 400)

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
      const message = data.message || (Array.isArray(data.errors) ? data.errors.join(' ') : '') || 'SlickPay a refusé la demande de paiement.'
      return json({ error: message }, 502)
    }
    await savePendingInvoice(env, data.id, user.id, planId, plan.credits).catch(() => {})
    return json({ id: data.id, url: data.url, amount: plan.price, currency: 'DZD' })
  }

  return json({ error: 'not found' }, 404)
}

const CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; connect-src 'self' https://dbazjkhjnljyonuywscb.supabase.co wss://dbazjkhjnljyonuywscb.supabase.co https://places.googleapis.com https://prodapi.slick-pay.com; font-src 'self' data:; frame-ancestors 'none'; base-uri 'self'; object-src 'none'"

function withSecurityHeaders(response) {
  const headers = new Headers(response.headers)
  headers.set('Content-Security-Policy', CSP)
  headers.set('X-Content-Type-Options', 'nosniff')
  headers.set('X-Frame-Options', 'DENY')
  headers.set('Referrer-Policy', 'strict-origin-when-cross-origin')
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers })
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
    return withSecurityHeaders(await env.ASSETS.fetch(new Request(new URL('/', url), request)))
  }

  const response = await env.ASSETS.fetch(request)
  if (response.status !== 404) return withSecurityHeaders(response)

  return withSecurityHeaders(await env.ASSETS.fetch(new Request(new URL('/', url), request)))
}

async function handleRequest(request, env) {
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

    if (url.pathname === '/api/places/status') {
      return handlePlacesStatus(env)
    }

    if (url.pathname === '/api/search') {
      return handleSearch(request, env, url)
    }

    if (url.pathname === '/api/leads/refresh' || url.pathname === '/api/leads/verify') {
      return handleLeads(request, env, url)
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
}

export default {
  async fetch(request, env) {
    try {
      return await handleRequest(request, env)
    } catch (err) {
      return json(
        { error: 'server_error', message: 'Le serveur a rencontré un problème. Réessayez dans un instant.' },
        502,
      )
    }
  },
}