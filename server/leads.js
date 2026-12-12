import { all, get, now, run } from './db.js'
import { HttpError } from './http.js'
import { scoreLead, scoreBand } from './scoring.js'
import { categoryLabel } from './plans.js'
import { placeDetails as placesDetails } from './providers/googlePlaces.js'
import { placeDetails as mapsDetails } from './providers/googleMaps.js'

const SOURCE_LABELS = {
  google_places: 'Google Places API',
  google_maps: 'Google Maps (browser)',
  demo: 'FindThem demo',
}

export function leadRow(b, extra = {}) {
  return {
    id: b.id,
    name: b.name,
    categoryKey: b.category_key,
    categoryLabel: b.category_label,
    country: b.country,
    region: b.region,
    city: b.city,
    address: b.address,
    phone: b.phone,
    email: b.email,
    website: b.website,
    latitude: b.latitude,
    longitude: b.longitude,
    source: b.source,
    sourceLabel: SOURCE_LABELS[b.source] || b.source,
    sourceUrl: b.source_url,
    verificationStatus: b.verification_status,
    verificationNote: b.verification_note,
    qualityScore: b.quality_score,
    qualityBand: scoreBand(b.quality_score),
    scoreBreakdown: b.score_breakdown ? JSON.parse(b.score_breakdown) : [],
    lastVerifiedAt: b.last_verified_at,
    firstSeenAt: b.first_seen_at,
    isDemo: b.source === 'demo',
    ...extra,
  }
}

function upsertBusiness(record) {
  const existing = get('SELECT * FROM businesses WHERE source = ? AND source_id = ?', [record.source, record.source_id])
  if (existing) {
    run(
      `UPDATE businesses SET name = ?, category_key = ?, category_label = ?, country = ?, region = ?, city = ?,
        address = ?, phone = ?, email = ?, website = ?, latitude = ?, longitude = ?, source_url = ?,
        verification_status = ?, verification_note = ?, last_verified_at = ?, raw_json = ?
       WHERE id = ?`,
      [
        record.name, record.category_key, record.category_label, record.country, record.region, record.city,
        record.address, record.phone, record.email, record.website, record.latitude, record.longitude,
        record.source_url, record.verification_status, record.verification_note, record.last_verified_at,
        JSON.stringify(record.raw || {}), existing.id,
      ],
    )
    return existing.id
  }
  const inserted = run(
    `INSERT INTO businesses (source, source_id, name, category_key, category_label, country, region, city,
       address, phone, email, website, latitude, longitude, source_url, verification_status, verification_note,
       last_verified_at, first_seen_at, raw_json)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      record.source, record.source_id, record.name, record.category_key, record.category_label, record.country,
      record.region, record.city, record.address, record.phone, record.email, record.website, record.latitude,
      record.longitude, record.source_url, record.verification_status, record.verification_note,
      record.last_verified_at, now(), JSON.stringify(record.raw || {}),
    ],
  )
  return Number(inserted.lastInsertRowid)
}

export function searchLabel(ctx) {
  const place = [ctx.cities?.[0], ctx.region, ctx.country].filter(Boolean)
  const where = place.length ? place.join(', ') : 'Worldwide'
  const what =
    ctx.customCategory ||
    (ctx.categories || []).map((c) => categoryLabel(c)).join(', ') ||
    (ctx.keyword ? `“${ctx.keyword}”` : 'All categories')
  return `${what} — ${where}`
}

export function ingestSearch({ user, ctx, result }) {
  const isLive = result.provider !== 'demo'
  let records = result.records || []
  let creditsSpent = 0
  let truncated = false

  if (isLive) {
    if (user.credits_remaining <= 0) {
      throw new HttpError(402, 'You have no lead credits left. Upgrade your plan to keep prospecting.', {
        code: 'no_credits',
      })
    }
    if (records.length > user.credits_remaining) {
      records = records.slice(0, user.credits_remaining)
      truncated = true
    }
    creditsSpent = records.length
  }

  const label = searchLabel(ctx)
  const inserted = run(
    `INSERT INTO searches (user_id, label, country, region, cities, categories, keyword, filters, provider, mode,
       results_count, credits_spent, notes, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      user.id, label, ctx.country || null, ctx.region || null, JSON.stringify(ctx.cities || []),
      JSON.stringify(ctx.categories || []), ctx.keyword || null, JSON.stringify(ctx.filters || {}),
      result.provider, result.mode, records.length, creditsSpent, result.note || null, now(),
    ],
  )
  const searchId = Number(inserted.lastInsertRowid)

  const scoringCtx = {
    categories: [...(ctx.categories || [])],
    keyword: ctx.keyword,
    country: ctx.country,
    region: ctx.region,
    city: ctx.cities?.[0],
  }

  for (const record of records) {
    const businessId = upsertBusiness(record)
    const row = get('SELECT * FROM businesses WHERE id = ?', [businessId])
    const { score, breakdown } = scoreLead(row, scoringCtx)
    run('UPDATE businesses SET quality_score = ?, score_breakdown = ? WHERE id = ?', [
      score,
      JSON.stringify(breakdown),
      businessId,
    ])
    run('INSERT OR REPLACE INTO search_businesses (search_id, business_id, score) VALUES (?, ?, ?)', [
      searchId,
      businessId,
      score,
    ])
    // Every lead found by a search goes to "My leads" automatically.
    // IGNORE keeps the status the user already set on that lead.
    run(
      'INSERT OR IGNORE INTO saved_leads (user_id, business_id, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
      [user.id, businessId, 'new', now(), now()],
    )
  }

  if (creditsSpent > 0) {
    run('UPDATE users SET credits_remaining = credits_remaining - ? WHERE id = ?', [creditsSpent, user.id])
    run('INSERT INTO credit_ledger (user_id, delta, reason, search_id, created_at) VALUES (?, ?, ?, ?, ?)', [
      user.id,
      -creditsSpent,
      `Search credits (${label})`,
      searchId,
      now(),
    ])
  }

  return {
    searchId,
    label,
    provider: result.provider,
    mode: result.mode,
    note: result.note,
    attribution: result.attribution || null,
    creditsSpent,
    truncated,
    resultsCount: records.length,
  }
}

export function recomputeScores(businessId) {
  const business = get('SELECT * FROM businesses WHERE id = ?', [businessId])
  if (!business) return
  const links = all(
    `SELECT sb.search_id, s.categories, s.keyword, s.country, s.region, s.cities
     FROM search_businesses sb JOIN searches s ON s.id = sb.search_id WHERE sb.business_id = ?`,
    [businessId],
  )
  for (const link of links) {
    const cities = safeParse(link.cities, [])
    const { score, breakdown } = scoreLead(business, {
      categories: safeParse(link.categories, []),
      keyword: link.keyword,
      country: link.country,
      region: link.region,
      city: cities[0],
    })
    run('UPDATE search_businesses SET score = ? WHERE search_id = ? AND business_id = ?', [score, link.search_id, businessId])
    run('UPDATE businesses SET quality_score = ?, score_breakdown = ? WHERE id = ?', [
      score,
      JSON.stringify(breakdown),
      businessId,
    ])
  }
}

function safeParse(value, fallback) {
  try {
    return JSON.parse(value)
  } catch {
    return fallback
  }
}

const SORTABLE = {
  name: 'b.name',
  category: 'b.category_label',
  city: 'b.city',
  country: 'b.country',
  score: 'sb.score',
  verified: 'b.last_verified_at',
  status: 'b.verification_status',
}

export function querySearchResults(searchId, filters = {}) {
  const where = ['sb.search_id = ?']
  const params = [searchId]

  if (filters.q) {
    where.push('(b.name LIKE ? OR b.city LIKE ? OR b.category_label LIKE ?)')
    const like = `%${filters.q}%`
    params.push(like, like, like)
  }
  if (filters.hasWebsite === 'yes') where.push("b.website IS NOT NULL AND b.website <> ''")
  if (filters.hasWebsite === 'no') where.push("(b.website IS NULL OR b.website = '')")
  if (filters.hasPhone === 'yes') where.push("b.phone IS NOT NULL AND b.phone <> ''")
  if (filters.hasPhone === 'no') where.push("(b.phone IS NULL OR b.phone = '')")
  if (filters.hasEmail === 'yes') where.push("b.email IS NOT NULL AND b.email <> ''")
  if (filters.hasEmail === 'no') where.push("(b.email IS NULL OR b.email = '')")
  if (Array.isArray(filters.categories) && filters.categories.length) {
    where.push(`b.category_key IN (${filters.categories.map(() => '?').join(',')})`)
    params.push(...filters.categories)
  }
  if (Array.isArray(filters.cities) && filters.cities.length) {
    where.push(`b.city IN (${filters.cities.map(() => '?').join(',')})`)
    params.push(...filters.cities)
  }
  if (Number(filters.minScore) > 0) {
    where.push('sb.score >= ?')
    params.push(Number(filters.minScore))
  }

  const orderBy = `${SORTABLE[filters.sort] || 'sb.score'} ${filters.dir === 'asc' ? 'ASC' : 'DESC'}`
  const rows = all(
    `SELECT b.*, sb.score AS search_score FROM search_businesses sb JOIN businesses b ON b.id = sb.business_id
     WHERE ${where.join(' AND ')} ORDER BY ${orderBy}, b.name ASC`,
    params,
  )

  let list = rows.map((r) => leadRow({ ...r, quality_score: r.search_score }))

  if (filters.dedupe) {
    const seen = new Set()
    list = list.filter((lead) => {
      const key = `${normalizeName(lead.name)}|${String(lead.city || '').toLowerCase()}`
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
  }

  const perPage = Math.min(Math.max(Number(filters.perPage) || 25, 5), 100)
  const total = list.length
  const pages = Math.max(1, Math.ceil(total / perPage))
  const page = Math.min(Math.max(Number(filters.page) || 1, 1), pages)
  const slice = list.slice((page - 1) * perPage, page * perPage)

  return { rows: slice, total, page, perPage, pages }
}

function normalizeName(name) {
  return String(name || '')
    .toLowerCase()
    .replace(/\b(inc|ltd|llc|gmbh|sarl|srl|sas|bv|nv|plc|co)\b\.?/g, '')
    .replace(/[^a-z0-9]/g, '')
}

/** Re-reads the Google record behind a lead to pick up the contact fields Google publishes. */
export async function refreshFromSource(businessId) {
  const business = get('SELECT * FROM businesses WHERE id = ?', [businessId])
  if (!business) throw new HttpError(404, 'Lead not found')
  if (!['google_places', 'google_maps'].includes(business.source)) {
    throw new HttpError(400, 'This lead does not come from a refreshable Google source')
  }

  let detail
  try {
    detail = business.source === 'google_places'
      ? await placesDetails({ placeId: business.source_id })
      : await mapsDetails({ url: business.source_url })
  } catch (err) {
    throw new HttpError(502, `The Google record could not be read right now (${err.message})`)
  }

  const next = {
    phone: detail.phone || business.phone,
    email: business.email,
    website: detail.website || business.website,
    address: detail.address || business.address,
    city: detail.city || business.city,
  }
  const found = [detail.phone ? 'phone' : null, detail.website ? 'website' : null].filter(Boolean)

  const note = found.length
    ? `Refreshed from Google on ${new Date().toISOString().slice(0, 10)}. Published contact details: ${found.join(', ')}.`
    : `Refreshed from Google on ${new Date().toISOString().slice(0, 10)}. Google publishes no phone or website for this business.`

  run(
    `UPDATE businesses SET phone = ?, email = ?, website = ?, address = ?, city = ?,
       verification_status = 'source_verified', verification_note = ?, last_verified_at = ?, raw_json = ?
     WHERE id = ?`,
    [next.phone, next.email, next.website, next.address, next.city, note, now(), JSON.stringify(detail.raw || {}), businessId],
  )
  recomputeScores(businessId)

  return {
    updated: next,
    found,
    note,
    sourceUrl: detail.sourceUrl || business.source_url,
    sourceEditedAt: null,
    lead: leadRow(get('SELECT * FROM businesses WHERE id = ?', [businessId])),
  }
}

export async function verifyWebsite(businessId) {
  const business = get('SELECT * FROM businesses WHERE id = ?', [businessId])
  if (!business) throw new HttpError(404, 'Lead not found')
  if (!business.website) {
    return { checked: false, status: 'no_website', message: 'No website on file for this business.' }
  }

  let reachable = false
  let message = ''
  let httpStatus = null
  try {
    const res = await fetch(business.website, {
      redirect: 'follow',
      headers: { 'User-Agent': process.env.PROVIDER_USER_AGENT || 'FindThemBot/1.0' },
      signal: AbortSignal.timeout(12000),
    })
    httpStatus = res.status
    reachable = res.status < 400
    message = `Website responded with HTTP ${res.status} on ${new Date().toISOString().slice(0, 10)}.`
    try {
      await res.body?.cancel()
    } catch {
      /* ignore */
    }
  } catch (err) {
    message = `Website could not be reached: ${err.name === 'TimeoutError' ? 'request timed out' : err.message}.`
  }

  const status = reachable ? 'website_reachable' : 'website_unreachable'
  run('UPDATE businesses SET verification_status = ?, verification_note = ?, last_verified_at = ? WHERE id = ?', [
    status,
    message,
    now(),
    businessId,
  ])
  recomputeScores(businessId)

  return { checked: true, status, httpStatus, message }
}
