import * as XLSX from 'xlsx'
import { supabase } from './supabase.js'
import { CATEGORIES, PLANS, PLAN_LIST, PAYMENT_STATUS, categoryLabel, limitsOf, can, CREDITS_PER_LEAD, SIGNUP_CREDITS } from './lib/catalog.js'
import { scoreLead, scoreBand } from './lib/scoring.js'
import { runSearch, fetchPlaceDetails, placesConfigured, mapsConfigured } from './lib/providers.js'
import { COUNTRIES } from '../server/geo.js'

/**
 * Supabase-native API layer.
 *
 * This module keeps the exact `api(path, { method, body })` contract the pages
 * already use, but every call is answered by Supabase (Auth + Postgres with row
 * level security) instead of the old Bun server. Nothing leaves the device
 * except the Google Places / Google Maps queries needed to discover businesses.
 */

export class ApiError extends Error {
  constructor(message, status = 400, code, data) {
    super(message)
    this.status = status
    this.code = code
    this.data = data
  }
}

const SOURCE_LABELS = {
  google_places: 'Live data',
  google_maps: 'Live data',
}

// ─── helpers ────────────────────────────────────────────────────────────────

async function currentUser() {
  let { data } = await supabase.auth.getSession()
  if (!data?.session?.user) {
    // The access token can lapse while the refresh token is still valid (long
    // sleep, stale tab). Try one refresh before asking the user to sign in.
    const refreshed = await supabase.auth.refreshSession()
    if (refreshed.data?.session?.user) data = refreshed.data
  }
  if (!data?.session?.user) throw new ApiError('Authentication required', 401)
  return data.session.user
}

const toUser = (p) =>
  p && {
    id: p.id,
    email: p.email,
    fullName: p.full_name,
    company: p.company,
    country: p.country,
    plan: p.plan,
    planStatus: p.plan_status,
    trialEndsAt: p.trial_ends_at,
    creditsRemaining: p.credits_remaining,
    role: p.role || 'user',
    isAdmin: p.role === 'admin',
    adminNote: p.admin_note || null,
    createdAt: p.created_at,
  }

const toPlan = (p) => ({
  ...(PLANS[p?.plan] || PLANS.starter),
  status: p?.plan_status || 'trial',
  trialEndsAt: p?.trial_ends_at || null,
  limits: limitsOf(p?.plan),
})

/** Reads the profile row, creating it if the signup trigger has not run. */
async function profile(user) {
  const { data, error } = await supabase.from('profiles').select('*').eq('id', user.id).maybeSingle()
  if (error) throw new ApiError(error.message, 500)
  if (data) {
    if (data.plan_status === 'suspended') {
      throw new ApiError('This account is suspended. Contact support.', 403, 'account_suspended')
    }
    // The API can keep an old schema in cache and omit the role column right
    // after it is added. Ask the database directly so an admin still gets in.
    if (data.role == null) {
      const { data: admin } = await supabase.rpc('is_admin')
      if (admin === true) data.role = 'admin'
    }
    return data
  }

  const { data: created, error: insertError } = await supabase
    .from('profiles')
    .insert({
      id: user.id,
      email: user.email,
      full_name: user.user_metadata?.full_name || String(user.email || '').split('@')[0],
      company: user.user_metadata?.company || null,
      country: user.user_metadata?.country || null,
      plan: 'starter',
      plan_status: 'trial',
      trial_ends_at: new Date(Date.now() + 14 * 86400000).toISOString(),
      credits_remaining: SIGNUP_CREDITS,
    })
    .select('*')
    .single()
  if (insertError) throw new ApiError(insertError.message, 500)
  return created
}

function leadFrom(b, score) {
  if (!b) return null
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
    qualityScore: score ?? b.quality_score ?? 0,
    qualityBand: scoreBand(score ?? b.quality_score ?? 0),
    scoreBreakdown: Array.isArray(b.score_breakdown) ? b.score_breakdown : [],
    rating: (typeof b.raw_json === 'object' && b.raw_json) ? (b.raw_json.rating ?? null) : null,
    reviewCount: (typeof b.raw_json === 'object' && b.raw_json) ? (b.raw_json.userRatingCount ?? null) : null,
    businessStatus: (typeof b.raw_json === 'object' && b.raw_json) ? (b.raw_json.businessStatus ?? null) : null,
    lastVerifiedAt: b.last_verified_at,
    firstSeenAt: b.first_seen_at,
    isDemo: b.source === 'demo',
  }
}

function searchLabel(ctx) {
  const place = [ctx.cities?.[0], ctx.region, ctx.country].filter(Boolean)
  const where = place.length ? place.join(', ') : 'Worldwide'
  const what =
    ctx.customCategory ||
    (ctx.categories || []).map((c) => categoryLabel(c)).join(', ') ||
    (ctx.keyword ? `“${ctx.keyword}”` : 'All categories')
  return `${what} — ${where}`
}

const normalizeName = (name) =>
  String(name || '')
    .toLowerCase()
    .replace(/\b(inc|ltd|llc|gmbh|sarl|srl|sas|bv|nv|plc|co)\b\.?/g, '')
    .replace(/[^a-z0-9]/g, '')

const str = (v, max = 200) => (typeof v === 'string' ? v.trim().slice(0, max) : '')
const arrayOf = (v) => (Array.isArray(v) ? v : [])

// ─── discovery ──────────────────────────────────────────────────────────────

async function createSearch(user, body) {
  const ctx = {
    country: str(body.country, 100),
    region: str(body.region, 100),
    cities: arrayOf(body.cities).slice(0, 10),
    categories: arrayOf(body.categories).slice(0, 30),
    keyword: str(body.keyword, 100),
    customCategory: str(body.customCategory, 100),
    limit: Math.min(Math.max(Number(body.limit) || 25, 1), 500),
  }
  const filters = body.filters && typeof body.filters === 'object' ? body.filters : {}

  if (!ctx.country && !ctx.region && ctx.cities.length === 0 && !ctx.keyword) {
    throw new ApiError('Choose a location (country, region or city) or add a keyword before searching.')
  }
  if (!ctx.categories.length && !ctx.customCategory && !ctx.keyword) {
    throw new ApiError('Select at least one business category.')
  }

  const advancedUsed = ['hasWebsite', 'hasPhone', 'hasEmail'].some((k) => filters[k] && filters[k] !== 'any') || Number(filters.minScore) > 0
  if (advancedUsed && !can(user.plan, 'advancedFilters')) {
    throw new ApiError(`Your ${toPlan(user).name} plan does not include advanced filters. Upgrade to Growth to unlock them.`, 403, 'plan_required')
  }

  const result = await runSearch({
    country: ctx.country,
    region: ctx.region,
    cities: ctx.cities,
    categories: ctx.categories,
    keyword: ctx.customCategory || ctx.keyword,
    limit: ctx.limit,
  })

  let records = result.records || []
  let truncated = false

  const plan = toPlan(user)
  const remaining = Number(user.credits_remaining ?? 0)
  // One live lead costs CREDITS_PER_LEAD credits (5). Search only for what the
  // account can pay, so a short balance never blocks the whole run.
  const affordableLeads = Math.floor(remaining / CREDITS_PER_LEAD)

  if (affordableLeads <= 0) {
    throw new ApiError(`Veuillez charger des crédits pour continuer. Chaque lead coûte ${CREDITS_PER_LEAD} crédits.`, 402, 'no_credits')
  }
  if (records.length > affordableLeads) {
    records = records.slice(0, affordableLeads)
    truncated = true
  }
  const creditsSpent = records.length * CREDITS_PER_LEAD

  const label = searchLabel(ctx)
  const scoringCtx = { categories: ctx.categories, keyword: ctx.keyword, country: ctx.country, region: ctx.region, city: ctx.cities[0] }

  const scored = records.map((record) => {
    const { score, breakdown } = scoreLead(record, scoringCtx)
    return {
      record,
      score,
      breakdown,
      row: {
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
      },
    }
  })

  const { data: searchRow, error: searchError } = await supabase
    .from('searches')
    .insert({
      user_id: user.id,
      label,
      country: ctx.country || null,
      region: ctx.region || null,
      cities: ctx.cities,
      categories: ctx.categories,
      keyword: ctx.keyword || null,
      filters,
      provider: result.provider,
      mode: result.mode,
      results_count: scored.length,
      credits_spent: creditsSpent,
      notes: result.note || null,
    })
    .select('id')
    .single()
  if (searchError) throw new ApiError(searchError.message, 500)
  const searchId = searchRow.id

  if (scored.length) {
    const { data: businesses, error: upsertError } = await supabase
      .from('businesses')
      .upsert(scored.map((s) => s.row), { onConflict: 'source,source_id' })
      .select('id, source, source_id')
    if (upsertError) throw new ApiError(upsertError.message, 500)

    const idByKey = new Map((businesses || []).map((b) => [`${b.source}|${b.source_id}`, b.id]))
    const links = scored
      .map((s) => {
        const id = idByKey.get(`${s.record.source}|${s.record.source_id}`)
        return id ? { search_id: searchId, business_id: id, score: s.score } : null
      })
      .filter(Boolean)

    if (links.length) {
      const { error: linkError } = await supabase.from('search_businesses').upsert(links, { onConflict: 'search_id,business_id' })
      if (linkError) throw new ApiError(linkError.message, 500)

      // Every lead found by a search goes to "My leads" automatically.
      // ignoreDuplicates keeps an existing status (contacted, converted, ...).
      const stamp = new Date().toISOString()
      const savedRows = links.map((link) => ({
        user_id: user.id,
        business_id: link.business_id,
        status: 'new',
        created_at: stamp,
        updated_at: stamp,
      }))
      const { error: saveError } = await supabase
        .from('saved_leads')
        .upsert(savedRows, { onConflict: 'user_id,business_id', ignoreDuplicates: true })
      if (saveError) throw new ApiError(saveError.message, 500)
    }
  }

  if (creditsSpent > 0) {
    const { error: spendError } = await supabase.rpc('spend_credits', {
      p_amount: creditsSpent,
      p_reason: `Search credits (${label})`,
      p_search: searchId,
    })
    if (spendError) {
      if (String(spendError.message).includes('NO_CREDITS')) {
        throw new ApiError(`Veuillez charger des crédits pour continuer. Chaque lead coûte ${CREDITS_PER_LEAD} crédits.`, 402, 'no_credits')
      }
      throw new ApiError(spendError.message, 500)
    }
  }

  const fresh = await profile(user)

  return {
    searchId,
    label,
    provider: result.provider,
    mode: result.mode,
    note: result.note,
    attribution: result.attribution || null,
    creditsSpent,
    truncated,
    resultsCount: scored.length,
    user: toUser(fresh),
    plan: toPlan(fresh),
    filters,
    query: ctx,
  }
}

async function searchResults(user, searchId, params) {
  const { data: search, error } = await supabase.from('searches').select('*').eq('id', searchId).eq('user_id', user.id).maybeSingle()
  if (error) throw new ApiError(error.message, 500)
  if (!search) throw new ApiError('Search not found', 404)

  const { data: links, error: linkError } = await supabase
    .from('search_businesses')
    .select('score, businesses!inner(*)')
    .eq('search_id', searchId)
  if (linkError) throw new ApiError(linkError.message, 500)

  let rows = (links || []).filter((l) => l.businesses).map((l) => leadFrom(l.businesses, l.score))

  const q = str(params.get('q'), 100).toLowerCase()
  const hasWebsite = params.get('hasWebsite') || 'any'
  const hasPhone = params.get('hasPhone') || 'any'
  const hasEmail = params.get('hasEmail') || 'any'
  const minScore = Number(params.get('minScore') || 0)
  const dedupe = params.get('dedupe') === '1'
  const sort = params.get('sort') || 'score'
  const dir = params.get('dir') === 'asc' ? 'asc' : 'desc'

  if (q) rows = rows.filter((r) => [r.name, r.city, r.categoryLabel].some((v) => String(v || '').toLowerCase().includes(q)))
  if (hasWebsite !== 'any') rows = rows.filter((r) => (hasWebsite === 'yes' ? !!r.website : !r.website))
  if (hasPhone !== 'any') rows = rows.filter((r) => (hasPhone === 'yes' ? !!r.phone : !r.phone))
  if (hasEmail !== 'any') rows = rows.filter((r) => (hasEmail === 'yes' ? !!r.email : !r.email))
  if (minScore > 0) rows = rows.filter((r) => Number(r.qualityScore || 0) >= minScore)

  if (dedupe) {
    const seen = new Set()
    rows = rows.filter((r) => {
      const key = `${normalizeName(r.name)}|${String(r.city || '').toLowerCase()}`
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
  }

  const sortKey = { name: 'name', category: 'categoryLabel', city: 'city', country: 'country', score: 'qualityScore', verified: 'lastVerifiedAt', status: 'verificationStatus' }[sort] || 'qualityScore'
  rows.sort((a, b) => {
    const av = a[sortKey] ?? ''
    const bv = b[sortKey] ?? ''
    if (typeof av === 'number' && typeof bv === 'number') return dir === 'asc' ? av - bv : bv - av
    return dir === 'asc' ? String(av).localeCompare(String(bv)) : String(bv).localeCompare(String(av))
  })

  const perPage = Math.min(Math.max(Number(params.get('perPage')) || 25, 5), 100)
  const total = rows.length
  const pages = Math.max(1, Math.ceil(total / perPage))
  const page = Math.min(Math.max(Number(params.get('page')) || 1, 1), pages)
  const slice = rows.slice((page - 1) * perPage, page * perPage)

  const ids = slice.map((r) => r.id)
  let savedMap = new Map()
  if (ids.length) {
    const { data: saved } = await supabase.from('saved_leads').select('id, business_id, status').eq('user_id', user.id).in('business_id', ids)
    savedMap = new Map((saved || []).map((r) => [r.business_id, r]))
  }

  return {
    search: {
      id: search.id,
      label: search.label,
      provider: search.provider,
      mode: search.mode,
      note: search.notes,
      resultsCount: search.results_count,
      creditsSpent: search.credits_spent,
      createdAt: search.created_at,
    },
    rows: slice.map((r) => ({
      ...r,
      savedId: savedMap.get(r.id)?.id || null,
      savedStatus: savedMap.get(r.id)?.status || null,
    })),
    total,
    page,
    perPage,
    pages,
  }
}

// ─── dashboard ──────────────────────────────────────────────────────────────

async function dashboard(user) {
  const { data: searches } = await supabase.from('searches').select('*').eq('user_id', user.id).order('id', { ascending: false }).limit(50)
  const searchIds = (searches || []).map((s) => s.id)

  let discovered = 0
  if (searchIds.length) {
    const { data: links } = await supabase.from('search_businesses').select('business_id').in('search_id', searchIds)
    discovered = new Set((links || []).map((l) => l.business_id)).size
  }

  const { data: saved } = await supabase.from('saved_leads').select('status').eq('user_id', user.id)
  const { data: exportRows } = await supabase.from('exports').select('*').eq('user_id', user.id).order('id', { ascending: false }).limit(5)
  const { count: exportsCount } = await supabase.from('exports').select('id', { count: 'exact', head: true }).eq('user_id', user.id)

  const statuses = { new: 0, contacted: 0, interested: 0, converted: 0 }
  for (const row of saved || []) statuses[row.status] = (statuses[row.status] || 0) + 1

  const creditsUsed = (searches || []).filter((s) => s.credits_spent > 0).reduce((sum, s) => sum + s.credits_spent, 0)

  return {
    stats: {
      leadsDiscovered: discovered,
      leadsSaved: (saved || []).length,
      searches: (searches || []).length,
      creditsRemaining: user.credits_remaining,
      creditsUsed,
      exports: exportsCount || 0,
      statuses,
    },
    recentSearches: (searches || []).slice(0, 6).map((s) => ({
      id: s.id,
      label: s.label,
      provider: s.provider,
      mode: s.mode,
      resultsCount: s.results_count,
      creditsSpent: s.credits_spent,
      country: s.country,
      region: s.region,
      createdAt: s.created_at,
    })),
    recentExports: (exportRows || []).map((e) => ({
      id: e.id,
      format: e.format,
      scope: e.scope,
      scopeLabel: e.scope_label,
      leadsCount: e.leads_count,
      filename: e.filename,
      createdAt: e.created_at,
    })),
    plan: toPlan(user),
    subscription: { status: user.plan_status, current_period_end: user.trial_ends_at },
    user: toUser(user),
  }
}

// ─── saved leads / CRM ──────────────────────────────────────────────────────

async function savedLeads(user, params) {
  const { data, error } = await supabase
    .from('saved_leads')
    .select('id, status, created_at, updated_at, businesses!inner(*)')
    .eq('user_id', user.id)
    .order('updated_at', { ascending: false })
  if (error) throw new ApiError(error.message, 500)

  const q = str(params.get('q'), 100).toLowerCase()
  const status = params.get('status') || ''
  const listId = Number(params.get('listId')) || 0
  const page = Math.max(Number(params.get('page')) || 1, 1)
  const perPage = Math.min(Math.max(Number(params.get('perPage')) || 25, 5), 100)

  let rows = (data || []).filter((r) => r.businesses)
  const counts = { new: 0, contacted: 0, interested: 0, converted: 0 }
  for (const row of rows) counts[row.status] = (counts[row.status] || 0) + 1

  if (listId) {
    const { data: items } = await supabase.from('lead_list_items').select('saved_lead_id').eq('list_id', listId)
    const allowed = new Set((items || []).map((i) => i.saved_lead_id))
    rows = rows.filter((r) => allowed.has(r.id))
  }
  if (status) rows = rows.filter((r) => r.status === status)
  if (q) {
    rows = rows.filter((r) =>
      [r.businesses.name, r.businesses.city, r.businesses.category_label].some((v) => String(v || '').toLowerCase().includes(q)),
    )
  }

  const total = rows.length
  const pages = Math.max(1, Math.ceil(total / perPage))
  const safePage = Math.min(page, pages)

  return {
    rows: rows.slice((safePage - 1) * perPage, safePage * perPage).map((r) => ({
      savedId: r.id,
      status: r.status,
      savedAt: r.created_at,
      updatedAt: r.updated_at,
      lead: leadFrom(r.businesses),
    })),
    total,
    page: safePage,
    perPage,
    pages,
    counts,
  }
}

async function saveLeads(user, businessIds) {
  const ids = arrayOf(businessIds).map(Number).filter(Number.isFinite).slice(0, 500)
  if (!ids.length) throw new ApiError('Select at least one lead to save')

  const { count: before } = await supabase.from('saved_leads').select('id', { count: 'exact', head: true }).eq('user_id', user.id)
  const rows = ids.map((id) => ({ user_id: user.id, business_id: id, status: 'new', created_at: new Date().toISOString(), updated_at: new Date().toISOString() }))
  const { error } = await supabase.from('saved_leads').upsert(rows, { onConflict: 'user_id,business_id', ignoreDuplicates: true })
  if (error) throw new ApiError(error.message, 500)
  const { count: after } = await supabase.from('saved_leads').select('id', { count: 'exact', head: true }).eq('user_id', user.id)

  return { added: Math.max(0, (after || 0) - (before || 0)), total: after || 0 }
}

// ─── lists / notes ──────────────────────────────────────────────────────────

async function lists(user) {
  const { data, error } = await supabase.from('lead_lists').select('*').eq('user_id', user.id).order('id', { ascending: false })
  if (error) throw new ApiError(error.message, 500)
  const { data: items } = await supabase.from('lead_list_items').select('list_id')
  const counts = {}
  for (const i of items || []) counts[i.list_id] = (counts[i.list_id] || 0) + 1
  return {
    lists: (data || []).map((l) => ({ id: l.id, name: l.name, itemCount: counts[l.id] || 0, createdAt: l.created_at })),
  }
}

// ─── exports ────────────────────────────────────────────────────────────────

const COLUMNS = [
  ['name', 'Business name'],
  ['category', 'Category'],
  ['country', 'Country'],
  ['region', 'Region / state'],
  ['city', 'City'],
  ['address', 'Address'],
  ['phone', 'Public business phone'],
  ['email', 'Public business email'],
  ['website', 'Website'],
  ['rating', 'Rating (Google)'],
  ['reviewCount', 'Review count'],
  ['businessStatus', 'Business status'],
  ['latitude', 'Latitude'],
  ['longitude', 'Longitude'],
  ['verification', 'Verification status'],
  ['score', 'Lead quality score'],
  ['verified', 'Date last verified'],
  ['source', 'Source'],
  ['sourceUrl', 'Source URL'],
]

const toExportRows = (leads) =>
  leads.map((l) => ({
    name: l.name || '',
    category: l.categoryLabel || '',
    country: l.country || '',
    region: l.region || '',
    city: l.city || '',
    address: l.address || '',
    phone: l.phone || '',
    email: l.email || '',
    website: l.website || '',
    rating: l.rating ?? '',
    reviewCount: l.reviewCount ?? '',
    businessStatus: l.businessStatus || '',
    latitude: l.latitude ?? '',
    longitude: l.longitude ?? '',
    verification: l.verificationStatus || 'unverified',
    score: l.qualityScore ?? 0,
    verified: l.lastVerifiedAt ? String(l.lastVerifiedAt).slice(0, 10) : '',
    source: l.sourceLabel || l.source || '',
    sourceUrl: l.sourceUrl || '',
  }))

const csvCell = (value) => {
  let s = value == null ? '' : String(value)
  // Prevent CSV/Excel formula injection: prefix dangerous leading chars.
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s
  return /[",\n\r;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

const slug = (value) =>
  String(value || 'leads')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '')
    .slice(0, 48) || 'leads'

async function collectLeads(user, payload) {
  const scope = payload.scope === 'list' ? 'list' : payload.scope === 'saved' ? 'saved' : 'search'

  if (scope === 'search') {
    const searchId = Number(payload.searchId)
    const { data: search } = await supabase.from('searches').select('id, label').eq('id', searchId).eq('user_id', user.id).maybeSingle()
    if (!search) throw new ApiError('Search not found', 404)
    const { data: links } = await supabase.from('search_businesses').select('score, businesses!inner(*)').eq('search_id', searchId)
    let leads = (links || []).filter((l) => l.businesses).map((l) => leadFrom(l.businesses, l.score))
    const selected = arrayOf(payload.businessIds).map(Number)
    if (selected.length) leads = leads.filter((l) => selected.includes(l.id))
    return { scope, label: search.label, leads }
  }

  if (scope === 'list') {
    const listId = Number(payload.listId)
    const { data: list } = await supabase.from('lead_lists').select('id, name').eq('id', listId).eq('user_id', user.id).maybeSingle()
    if (!list) throw new ApiError('List not found', 404)
    const { data: items } = await supabase.from('lead_list_items').select('saved_lead_id').eq('list_id', listId)
    const ids = (items || []).map((i) => i.saved_lead_id)
    if (!ids.length) return { scope, label: list.name, leads: [] }
    const { data } = await supabase.from('saved_leads').select('businesses!inner(*)').eq('user_id', user.id).in('id', ids)
    return { scope, label: list.name, leads: (data || []).filter((r) => r.businesses).map((r) => leadFrom(r.businesses)) }
  }

  const { data } = await supabase.from('saved_leads').select('id, businesses!inner(*)').eq('user_id', user.id).order('updated_at', { ascending: false })
  let rows = (data || []).filter((r) => r.businesses)
  const selected = arrayOf(payload.savedIds).map(Number)
  if (selected.length) rows = rows.filter((r) => selected.includes(r.id))
  return { scope, label: 'Saved leads', leads: rows.map((r) => leadFrom(r.businesses)) }
}

function triggerDownload(blob, filename) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}

// ─── route dispatch ─────────────────────────────────────────────────────────

export async function api(path, { method = 'GET', body } = {}) {
  const [pathname, query] = path.split('?')
  const params = new URLSearchParams(query || '')
  const parts = pathname.split('/').filter(Boolean) // ['api', ...]
  const rest = parts.slice(1)
  const payload = body || {}

  // Routes that need the signed-in user. The password recovery routes are
  // public: the user is signed out when they ask for the reset email.
  const isPublicAuth = rest[0] === 'auth' && (rest[1] === 'forgot' || rest[1] === 'reset')
  const needsUser = !(rest[0] === 'meta' || rest[0] === 'geo' || isPublicAuth)
  const user = needsUser ? await profile(await currentUser()) : null

  if (rest[0] === 'meta') {
    return {
      categories: CATEGORIES,
      plans: PLAN_LIST,
      providers: [
        {
          id: 'google_places',
          label: 'Live data',
          license: '',
          allowsCommercialExport: true,
          enabled: true,
          configured: await placesConfigured(),
          notes: '',
        },
        {
          id: 'google_maps',
          label: 'Live data',
          license: '',
          allowsCommercialExport: false,
          enabled: true,
          configured: mapsConfigured(),
          notes: '',
        },
      ],
      payment: PAYMENT_STATUS,
      defaultProvider: 'auto',
      attribution: '',
    }
  }

  if (rest[0] === 'geo' && rest[1] === 'countries') return { countries: COUNTRIES }

  if (rest[0] === 'auth' && rest[1] === 'me') {
    return { user: toUser(user), plan: toPlan(user), payment: PAYMENT_STATUS }
  }

  if (rest[0] === 'auth' && rest[1] === 'forgot' && method === 'POST') {
    const email = str(payload.email, 254)
    if (email) {
      // Send the recovery link to the reset screen, not back to this form.
      // The packaged app runs from file://, where an origin redirect is invalid.
      const { error } = await supabase.auth.resetPasswordForEmail(email, {
        ...(/^https?:$/.test(window.location.protocol)
          ? { redirectTo: `${window.location.origin}/reset` }
          : {}),
      })
      if (error) {
        // Supabase answers success for an unknown address, so any error here is
        // a real delivery problem: rate limit, SMTP failure or blocked domain.
        const message = String(error.message || '')
        if (/rate limit|too many/i.test(message)) {
          throw new ApiError('Too many reset emails. Wait one hour, then try again.', 429)
        }
        throw new ApiError(`The reset email could not be sent: ${message}`, 400)
      }
    }
    return {
      ok: true,
      message: 'If this email has an account, a password reset link has been sent.',
      delivery: 'email',
      deliveryNote: 'Supabase sends the reset email when SMTP is configured in your project.',
      resetUrl: null,
    }
  }

  if (rest[0] === 'auth' && rest[1] === 'reset' && method === 'POST') {
    const password = String(payload.password || '')
    if (password.length < 8) throw new ApiError('Password must be at least 8 characters long')
    const { error } = await supabase.auth.updateUser({ password })
    if (error) throw new ApiError(error.message)
    return { ok: true }
  }

  if (rest[0] === 'dashboard') return dashboard(user)

  if (rest[0] === 'search' && method === 'POST') return createSearch(user, payload)
  if (rest[0] === 'searches' && !rest[1]) {
    const { data } = await supabase.from('searches').select('*').eq('user_id', user.id).order('id', { ascending: false }).limit(50)
    return { searches: (data || []).map((s) => ({ id: s.id, label: s.label, provider: s.provider, mode: s.mode, resultsCount: s.results_count, creditsSpent: s.credits_spent, createdAt: s.created_at })) }
  }
  if (rest[0] === 'searches' && rest[2] === 'results') return searchResults(user, Number(rest[1]), params)
  if (rest[0] === 'searches' && method === 'DELETE') {
    await supabase.from('searches').delete().eq('id', Number(rest[1])).eq('user_id', user.id)
    return { ok: true }
  }

  if (rest[0] === 'businesses' && rest[2] === 'verify') return verifyWebsite(user, Number(rest[1]))
  if (rest[0] === 'businesses' && rest[2] === 'refresh-source') return refreshSource(user, Number(rest[1]))
  if (rest[0] === 'businesses' && !rest[2]) {
    const leadId = Number(rest[1])
    const { data: business } = await supabase.from('businesses').select('*').eq('id', leadId).maybeSingle()
    if (!business) throw new ApiError('Lead not found', 404)
    const { data: saved } = await supabase.from('saved_leads').select('*').eq('user_id', user.id).eq('business_id', leadId).maybeSingle()
    const notes = saved
      ? (await supabase.from('lead_notes').select('*').eq('user_id', user.id).eq('saved_lead_id', saved.id).order('id', { ascending: false })).data
      : []
    const listRows = saved
      ? (await supabase.from('lead_list_items').select('list_id').eq('saved_lead_id', saved.id)).data
      : []
    const listIds = (listRows || []).map((r) => r.list_id)
    const listData = listIds.length
      ? (await supabase.from('lead_lists').select('id, name').in('id', listIds)).data
      : []
    return {
      lead: leadFrom(business),
      saved: saved ? { savedId: saved.id, status: saved.status, savedAt: saved.created_at } : null,
      notes: (notes || []).map((n) => ({ id: n.id, body: n.body, createdAt: n.created_at })),
      lists: listData || [],
      provider: null,
    }
  }

  if (rest[0] === 'saved' && rest[1] === 'bulk-delete' && method === 'POST') {
    const ids = arrayOf(payload.ids).map(Number).filter(Number.isFinite)
    if (!ids.length) throw new ApiError('Select at least one lead')
    await supabase.from('saved_leads').delete().eq('user_id', user.id).in('id', ids)
    return { removed: ids.length }
  }
  if (rest[0] === 'saved' && !rest[1] && method === 'POST') return saveLeads(user, payload.businessIds)
  if (rest[0] === 'saved' && !rest[1]) return savedLeads(user, params)
  if (rest[0] === 'saved' && rest[2] === 'notes' && method === 'POST') {
    const text = str(payload.body, 2000)
    if (!text) throw new ApiError('Note is required')
    if (!can(user.plan, 'crm')) throw new ApiError('Your plan does not include private notes. Upgrade to Pro.', 403, 'plan_required')
    const { data } = await supabase.from('lead_notes').insert({ user_id: user.id, saved_lead_id: Number(rest[1]), body: text }).select('*')
    await supabase.from('saved_leads').update({ updated_at: new Date().toISOString() }).eq('id', Number(rest[1])).eq('user_id', user.id)
    return { ok: true, notes: data || [] }
  }
  if (rest[0] === 'saved' && method === 'PATCH') {
    const status = str(payload.status, 20)
    if (!['new', 'contacted', 'interested', 'converted'].includes(status)) throw new ApiError('Unknown lead status')
    if (!can(user.plan, 'crm')) throw new ApiError('Updating statuses is part of Pro. Upgrade to unlock it.', 403, 'plan_required')
    await supabase.from('saved_leads').update({ status, updated_at: new Date().toISOString() }).eq('id', Number(rest[1])).eq('user_id', user.id)
    return { ok: true, status }
  }
  if (rest[0] === 'saved' && method === 'DELETE') {
    await supabase.from('saved_leads').delete().eq('id', Number(rest[1])).eq('user_id', user.id)
    return { ok: true }
  }
  if (rest[0] === 'notes' && method === 'DELETE') {
    await supabase.from('lead_notes').delete().eq('id', Number(rest[1])).eq('user_id', user.id)
    return { ok: true }
  }

  if (rest[0] === 'lists' && !rest[1] && method === 'GET') return lists(user)
  if (rest[0] === 'lists' && !rest[1] && method === 'POST') {
    if (!can(user.plan, 'lists')) throw new ApiError('Saved lists are part of Growth. Upgrade to unlock them.', 403, 'plan_required')
    const name = str(payload.name, 60)
    if (!name) throw new ApiError('List name is required')
    const { data, error } = await supabase.from('lead_lists').insert({ user_id: user.id, name }).select('*').single()
    if (error) throw new ApiError(error.message, 500)
    return { id: data.id, name: data.name, itemCount: 0 }
  }
  if (rest[0] === 'lists' && rest[2] === 'items' && rest[3] && method === 'DELETE') {
    await supabase.from('lead_list_items').delete().eq('list_id', Number(rest[1])).eq('saved_lead_id', Number(rest[3]))
    return { ok: true }
  }
  if (rest[0] === 'lists' && rest[2] === 'items' && method === 'POST') {
    if (!can(user.plan, 'lists')) throw new ApiError('Saved lists are part of Growth.', 403, 'plan_required')
    const savedIds = arrayOf(payload.savedIds).map(Number).filter(Number.isFinite)
    const rows = savedIds.map((id) => ({ list_id: Number(rest[1]), saved_lead_id: id }))
    if (rows.length) await supabase.from('lead_list_items').upsert(rows, { onConflict: 'list_id,saved_lead_id', ignoreDuplicates: true })
    return { added: rows.length }
  }
  if (rest[0] === 'lists' && method === 'PATCH') {
    await supabase.from('lead_lists').update({ name: str(payload.name, 60) }).eq('id', Number(rest[1])).eq('user_id', user.id)
    return { ok: true }
  }
  if (rest[0] === 'lists' && method === 'DELETE') {
    await supabase.from('lead_lists').delete().eq('id', Number(rest[1])).eq('user_id', user.id)
    return { ok: true }
  }

  if (rest[0] === 'exports' && method === 'GET') {
    const { data } = await supabase.from('exports').select('*').eq('user_id', user.id).order('id', { ascending: false }).limit(100)
    return {
      exports: (data || []).map((e) => ({
        id: e.id,
        format: e.format,
        scope: e.scope,
        scopeLabel: e.scope_label,
        leadsCount: e.leads_count,
        filename: e.filename,
        createdAt: e.created_at,
        provider: e.provider,
      })),
    }
  }

  if (rest[0] === 'billing' && rest[1] === 'checkout' && method === 'POST') {
    const planId = str(payload.plan, 20)
    if (!PLANS[planId]) throw new ApiError('Unknown plan')
    const { data: authData } = await supabase.auth.getSession()
    const token = authData?.session?.access_token || ''
    const res = await fetch('/api/slickpay/checkout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ plan: planId, accessToken: token }),
    })
    const result = await res.json().catch(() => ({}))
    if (!res.ok) throw new ApiError(result.error || 'The payment request failed. Try again.', res.status)
    return result
  }

  if (rest[0] === 'billing') {
    const { data: ledger } = await supabase.from('credit_ledger').select('*').eq('user_id', user.id).order('id', { ascending: false }).limit(25)
    return {
      plan: toPlan(user),
      plans: PLAN_LIST,
      subscription: { status: user.plan_status, current_period_end: user.trial_ends_at },
      credits: { remaining: user.credits_remaining, included: (PLANS[user.plan] || PLANS.starter).credits },
      ledger: (ledger || []).map((l) => ({ id: l.id, delta: l.delta, reason: l.reason, createdAt: l.created_at })),
      payment: PAYMENT_STATUS,
    }
  }

  if (rest[0] === 'profile' && rest[1] === 'password' && method === 'POST') {
    const current = String(payload.currentPassword || '')
    const next = String(payload.newPassword || '')
    if (next.length < 8) throw new ApiError('New password must be at least 8 characters long')
    const { error: signInError } = await supabase.auth.signInWithPassword({ email: user.email, password: current })
    if (signInError) throw new ApiError('Current password is incorrect')
    const { error } = await supabase.auth.updateUser({ password: next })
    if (error) throw new ApiError(error.message)
    return { ok: true }
  }

  if (rest[0] === 'marche' && rest[1] === 'groups' && method === 'GET') return marcheGroups(params, false)

  if (rest[0] === 'affiliate') {
    if (rest[1] === 'catalog') return affiliateCatalog(params)
    if (rest[1] === 'products' && rest[2]) return affiliateProduct(rest[2])
    if (rest[1] === 'geo') return affiliateGeo(params)
    if (rest[1] === 'orders' && !rest[2] && method === 'POST') return affiliateCreateOrder(payload)
    if (rest[1] === 'orders' && !rest[2]) return affiliateOrders(user, params)
    if (rest[1] === 'orders' && rest[3] === 'cancel' && method === 'POST') return affiliateCancelOrder(rest[2])
    if (rest[1] === 'orders' && rest[2] && method === 'GET') return affiliateOrderDetail(rest[2])
    throw new ApiError(`Unknown affiliate endpoint: ${method} ${pathname}`, 404)
  }

  if (rest[0] === 'admin') {
    adminOnly(user)

    if (rest[1] === 'affiliate' && rest[2] === 'overview') return adminAffiliateOverview()
    if (rest[1] === 'affiliate' && rest[2] === 'products' && !rest[3]) return adminAffiliateProducts(params)
    if (rest[1] === 'affiliate' && rest[2] === 'products' && rest[3] === 'import' && method === 'POST') {
      return adminAffiliateImport(payload.rows)
    }
    if (rest[1] === 'affiliate' && rest[2] === 'products' && rest[3] === 'active' && method === 'POST') {
      return adminAffiliateSetActive(payload)
    }
    if (rest[1] === 'affiliate' && rest[2] === 'rates' && method === 'POST') return adminAffiliateSetRates(payload.rows)
    if (rest[1] === 'affiliate' && rest[2] === 'rates') return wilayaRates()
    if (rest[1] === 'affiliate' && rest[2] === 'orders' && !rest[3]) return affiliateOrders(user, params, true)
    if (rest[1] === 'affiliate' && rest[2] === 'orders' && rest[4] === 'status' && method === 'POST') {
      return adminAffiliateSetStatus(rest[3], payload)
    }
    if (rest[1] === 'affiliate' && rest[2] === 'summary') return adminAffiliateSummary()

    if (rest[1] === 'marche' && rest[2] === 'groups' && rest[3] === 'import' && method === 'POST') {
      return adminMarcheImport(payload.rows)
    }
    if (rest[1] === 'marche' && rest[2] === 'groups' && !rest[3]) return marcheGroups(params, true)
    if (rest[1] === 'marche' && rest[2] === 'groups' && method === 'DELETE') return adminMarcheDelete(rest[3])

    if (rest[1] === 'overview') return adminOverview()
    if (rest[1] === 'users' && !rest[2]) return adminUsers(params)

    if (rest[1] === 'users' && rest[3] === 'role' && method === 'PATCH') {
      const role = str(payload.role, 20)
      if (!['admin', 'user'].includes(role)) throw new ApiError('Unknown role')
      const { error } = await supabase.rpc('admin_set_role', { target_user: rest[2], p_role: role })
      if (error) throw new ApiError(error.message, 400)
      return { ok: true, role }
    }

    if (rest[1] === 'users' && method === 'PATCH') {
      const rawCredits = payload.credits
      const credits = rawCredits === '' || rawCredits == null ? null : Number(rawCredits)
      if (credits != null && (!Number.isFinite(credits) || credits < 0)) {
        throw new ApiError('Credits must be a positive number')
      }
      const { error } = await supabase.rpc('admin_set_user', {
        target_user: rest[2],
        p_plan: payload.plan ? str(payload.plan, 20) : null,
        p_plan_status: payload.planStatus ? str(payload.planStatus, 20) : null,
        p_credits: credits,
        p_admin_note: payload.adminNote == null ? null : str(payload.adminNote, 500),
      })
      if (error) throw new ApiError(error.message, 400)
      return { ok: true }
    }

    if (rest[1] === 'searches' && !rest[2]) return adminSearches()
    if (rest[1] === 'searches' && method === 'DELETE') return adminDelete('searches', rest[2])
    if (rest[1] === 'leads' && !rest[2]) return adminLeads(params)
    if (rest[1] === 'leads' && method === 'DELETE') return adminDelete('businesses', rest[2])
    if (rest[1] === 'exports' && !rest[2]) return adminExports()
    if (rest[1] === 'exports' && method === 'DELETE') return adminDelete('exports', rest[2])

    throw new ApiError(`Unknown admin endpoint: ${method} ${pathname}`, 404)
  }

  if (rest[0] === 'profile' && method === 'PATCH') {
    const fullName = str(payload.fullName, 80)
    if (!fullName) throw new ApiError('Full name is required')
    const { data, error } = await supabase
      .from('profiles')
      .update({ full_name: fullName, company: str(payload.company, 100) || null, country: str(payload.country, 100) || null })
      .eq('id', user.id)
      .select('*')
      .single()
    if (error) throw new ApiError(error.message, 500)
    return { user: toUser(data) }
  }

  throw new ApiError(`Unknown endpoint: ${method} ${pathname}`, 404)
}

// ─── exports with a real file download ──────────────────────────────────────

export async function downloadExport(payload) {
  const user = await profile(await currentUser())
  const format = payload.format === 'xlsx' ? 'xlsx' : 'csv'
  if (format === 'xlsx' && !can(user.plan, 'xlsx')) {
    throw new ApiError('Excel export is part of Growth. Upgrade to unlock it.', 403, 'plan_required')
  }

  const { scope, label, leads } = await collectLeads(user, payload)
  if (!leads.length) throw new ApiError('There is nothing to export for this selection.', 409)

  const exportable = leads.filter((l) => l.source !== 'demo')
  const skipped = leads.length - exportable.length
  if (!exportable.length) {
    throw new ApiError('The selected records are demo samples, which cannot be exported as business data. Run a live search first.', 409, 'export_not_permitted')
  }

  const rows = toExportRows(exportable)
  const stamp = new Date().toISOString().slice(0, 10)
  const filename = `leadatlas-${slug(label)}-${stamp}.${format}`

  let blob
  if (format === 'xlsx') {
    const headers = COLUMNS.map(([, header]) => header)
    const data = rows.map((r) => Object.fromEntries(COLUMNS.map(([key, header]) => [header, r[key]])))
    const sheet = XLSX.utils.json_to_sheet(data, { header: headers })
    // Column widths based on content.
    const widths = COLUMNS.map(([key, header]) => {
      let max = header.length
      for (const r of rows) {
        const v = r[key]
        const len = v == null ? 0 : String(v).length
        if (len > max) max = len
      }
      return { wch: Math.min(Math.max(max + 2, 12), 48) }
    })
    sheet['!cols'] = widths
    // Freeze the header row and enable autofilter.
    sheet['!freeze'] = { xSplit: 0, ySplit: 1 }
    sheet['!view'] = [{ state: 'frozen', ySplit: 1, xSplit: 0 }]
    const lastCol = XLSX.utils.encode_col(headers.length - 1)
    sheet['!autofilter'] = { ref: `A1:${lastCol}${rows.length + 1}` }
    const book = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(book, sheet, 'Leads')
    // Bold header row.
    const headerStyle = { font: { bold: true, color: { rgb: 'FFFFFF' } }, fill: { fgColor: { rgb: '2563EB' } } }
    for (let c = 0; c < headers.length; c++) {
      const cellRef = XLSX.utils.encode_cell({ r: 0, c })
      if (sheet[cellRef]) sheet[cellRef].s = headerStyle
    }
    const bytes = XLSX.write(book, { type: 'array', bookType: 'xlsx', cellStyles: true })
    blob = new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
  } else {
    const header = COLUMNS.map(([, h]) => csvCell(h)).join(',')
    const body = rows.map((r) => COLUMNS.map(([key]) => csvCell(r[key])).join(','))
    blob = new Blob(['\uFEFF' + [header, ...body].join('\r\n') + '\r\n'], { type: 'text/csv;charset=utf-8' })
  }

  triggerDownload(blob, filename)

  await supabase.from('exports').insert({
    user_id: user.id,
    format,
    scope,
    scope_label: label,
    leads_count: exportable.length,
    filename,
    provider: exportable[0]?.source || null,
  })

  return { filename, count: exportable.length, skipped }
}

// ─── verification helpers ───────────────────────────────────────────────────

async function refreshSource(user, businessId) {
  const { data: business } = await supabase.from('businesses').select('*').eq('id', businessId).maybeSingle()
  if (!business) throw new ApiError('Lead not found', 404)
  if (!['google_places', 'google_maps'].includes(business.source)) {
    throw new ApiError('This lead does not come from a refreshable live source')
  }

  let detail
  try {
    detail = await fetchPlaceDetails({ source: business.source, sourceId: business.source_id, sourceUrl: business.source_url })
  } catch (err) {
    throw new ApiError(`The record could not be read right now (${err.message})`, 502)
  }

  const found = [detail.phone && 'phone', detail.website && 'website'].filter(Boolean)
  const note = found.length
    ? `Refreshed on ${new Date().toISOString().slice(0, 10)}. Published contact details: ${found.join(', ')}.`
    : `Refreshed on ${new Date().toISOString().slice(0, 10)}. No phone or website is published for this business.`

  const patch = {
    phone: detail.phone || business.phone,
    website: detail.website || business.website,
    address: detail.address || business.address,
    city: detail.city || business.city,
    verification_status: 'source_verified',
    verification_note: note,
    last_verified_at: new Date().toISOString(),
    raw_json: detail.raw || {},
  }

  const { score, breakdown } = scoreLead({ ...business, ...patch }, {})
  patch.quality_score = score
  patch.score_breakdown = breakdown

  const { data: updated } = await supabase.from('businesses').update(patch).eq('id', businessId).select('*').single()

  return {
    updated: { phone: patch.phone, email: patch.email, website: patch.website, address: patch.address, city: patch.city },
    found,
    note,
    sourceUrl: detail.sourceUrl || business.source_url,
    sourceEditedAt: null,
    lead: leadFrom(updated),
  }
}

async function verifyWebsite(user, businessId) {
  const { data: business } = await supabase.from('businesses').select('*').eq('id', businessId).maybeSingle()
  if (!business) throw new ApiError('Lead not found', 404)
  if (!business.website) {
    return { checked: false, status: 'no_website', message: 'No website on file for this business.' }
  }

  // Browsers cannot read the HTTP status of a cross-origin site, so this is a
  // reachability check: a network error means unreachable, anything else means
  // the host answered.
  let reachable = false
  let message = ''
  try {
    await fetch(business.website, { mode: 'no-cors', cache: 'no-store', signal: AbortSignal.timeout(12000) })
    reachable = true
    message = `Website host answered a reachability check on ${new Date().toISOString().slice(0, 10)} (HTTP status is not readable cross-origin).`
  } catch (err) {
    message = `Website could not be reached: ${err.name === 'TimeoutError' ? 'request timed out' : err.message}.`
  }

  const status = reachable ? 'website_reachable' : 'website_unreachable'
  const { score, breakdown } = scoreLead({ ...business, verification_status: status }, {})
  const { data: updated } = await supabase
    .from('businesses')
    .update({ verification_status: status, verification_note: message, last_verified_at: new Date().toISOString(), quality_score: score, score_breakdown: breakdown })
    .eq('id', businessId)
    .select('*')
    .single()

  return { checked: true, status, httpStatus: null, message, lead: leadFrom(updated) }
}

// ─── affiliate marketing ────────────────────────────────────────────────────

// Messages lisibles pour les erreurs levées par les fonctions SQL.
const AFFILIATE_ERRORS = {
  NOT_AUTHENTICATED: 'Session expirée, reconnectez-vous.',
  INVALID_QUANTITY: 'La quantité doit être comprise entre 1 et 999.',
  CUSTOMER_NAME_REQUIRED: 'Le nom du client est obligatoire.',
  INVALID_PHONE: 'Téléphone invalide : 05/06/07 + 8 chiffres, ou +213 suivi du numéro.',
  ADDRESS_REQUIRED: 'Une adresse est obligatoire pour une livraison à domicile.',
  INVALID_DELIVERY_TYPE: 'Type de livraison invalide.',
  PRODUCT_NOT_FOUND: 'Produit introuvable.',
  PRODUCT_INACTIVE: "Ce produit n'est plus disponible.",
  SELL_PRICE_TOO_LOW: 'Le prix de vente doit être au moins égal au prix de base.',
  INVALID_WILAYA: 'Wilaya invalide.',
  INVALID_COMMUNE: 'Commune invalide pour cette wilaya.',
  DELIVERY_UNAVAILABLE: 'Livraison non disponible pour ce type dans cette wilaya.',
  ORDER_NOT_FOUND: 'Commande introuvable.',
  ORDER_NOT_CANCELLABLE: 'Seule une commande « nouvelle » peut être annulée.',
  NOT_ADMIN: "Action réservée à l'administrateur.",
  INVALID_STATUS: 'Statut invalide.',
  INVALID_STATUS_TRANSITION: 'Transition de statut non autorisée.',
  NOTHING_SELECTED: 'Sélectionnez au moins un produit.',
  TOO_MANY_ROWS: 'Trop de lignes en une seule fois.',
  INVALID_ROWS: 'Données invalides.',
  INVALID_PRICE: 'Prix invalide.',
}

function rpcError(error) {
  const message = String(error?.message || '')
  const key = Object.keys(AFFILIATE_ERRORS).find((k) => message.includes(k))
  if (key) return new ApiError(AFFILIATE_ERRORS[key], 400, key)
  return new ApiError(message || 'Erreur serveur', 500)
}

const toProduct = (p) => ({
  id: p.id,
  sawa9lyId: p.sawa9ly_id,
  name: p.name,
  description: p.description,
  image: p.image,
  images: Array.isArray(p.images) ? p.images.filter(Boolean) : [],
  category: p.category,
  subcategory: p.subcategory,
  basePrice: Number(p.base_price || 0),
  isActive: p.is_active,
  createdAt: p.created_at,
  updatedAt: p.updated_at,
})

const toOrder = (o, wilayaName, communeName) => ({
  id: o.id,
  number: o.order_number,
  productId: o.product_id,
  productName: o.product_name,
  quantity: o.quantity,
  basePrice: Number(o.base_price || 0),
  sellPrice: Number(o.sell_price || 0),
  deliveryType: o.delivery_type,
  deliveryFee: Number(o.delivery_fee || 0),
  total: Number(o.total || 0),
  commission: Number(o.commission || 0),
  commissionStatus: o.commission_status,
  customerName: o.customer_name,
  customerPhone: o.customer_phone,
  wilayaCode: o.wilaya_code,
  wilayaName: wilayaName || null,
  communeId: o.commune_id,
  communeName: communeName || null,
  address: o.address,
  note: o.note,
  status: o.status,
  createdAt: o.created_at,
  updatedAt: o.updated_at,
  affiliateId: o.affiliate_id,
})

async function affiliateCatalog(params) {
  const q = cleanSearch(str(params.get('q'), 80))
  const category = str(params.get('category'), 120)
  const page = Math.max(Number(params.get('page')) || 1, 1)
  const perPage = Math.min(Math.max(Number(params.get('perPage')) || 24, 6), 60)

  let query = supabase
    .from('affiliate_products')
    .select('id, sawa9ly_id, name, description, image, images, category, subcategory, base_price, is_active', { count: 'exact' })
    .eq('is_active', true)
    .order('name', { ascending: true })
    .range((page - 1) * perPage, page * perPage - 1)
  if (q) query = query.or(`name.ilike.%${q}%,category.ilike.%${q}%,subcategory.ilike.%${q}%`)
  if (category) query = query.eq('category', category)

  const { data, error, count } = await query
  if (error) throw new ApiError(error.message, 500)

  let categories = []
  if (!category) {
    const { data: rows } = await supabase
      .from('affiliate_products')
      .select('category')
      .eq('is_active', true)
      .not('category', 'is', null)
      .limit(2000)
    categories = [...new Set((rows || []).map((r) => r.category).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'fr'))
  }

  return {
    rows: (data || []).map(toProduct),
    total: count || 0,
    page,
    perPage,
    pages: Math.max(1, Math.ceil((count || 0) / perPage)),
    categories,
  }
}

async function affiliateProduct(id) {
  const { data, error } = await supabase.from('affiliate_products').select('*').eq('id', Number(id)).maybeSingle()
  if (error) throw new ApiError(error.message, 500)
  if (!data) throw new ApiError('Produit introuvable.', 404)
  return { product: toProduct(data) }
}

/** Wilayas + tarifs Bureau / Porte. Un prix nul = livraison indisponible. */
async function wilayaRates() {
  const [{ data: wilayas, error: wError }, { data: rates, error: rError }] = await Promise.all([
    supabase.from('wilayas').select('code, name, name_ar').order('code'),
    supabase.from('delivery_rates').select('wilaya_code, price_office, price_home, updated_at'),
  ])
  if (wError) throw new ApiError(wError.message, 500)
  if (rError) throw new ApiError(rError.message, 500)
  const rateMap = new Map((rates || []).map((r) => [r.wilaya_code, r]))
  const rows = (wilayas || []).map((w) => {
    const rate = rateMap.get(w.code)
    return {
      code: w.code,
      name: w.name,
      nameAr: w.name_ar,
      priceOffice: rate?.price_office == null ? null : Number(rate.price_office),
      priceHome: rate?.price_home == null ? null : Number(rate.price_home),
      available: rate?.price_office != null || rate?.price_home != null,
      updatedAt: rate?.updated_at || null,
    }
  })
  return { rows, configured: rows.filter((r) => r.available).length }
}

async function affiliateGeo(params) {
  const base = await wilayaRates()
  const wilaya = Number(params.get('wilaya')) || 0
  let communes = []
  if (wilaya) {
    const { data, error } = await supabase
      .from('communes')
      .select('id, name, name_ar')
      .eq('wilaya_code', wilaya)
      .order('name')
    if (error) throw new ApiError(error.message, 500)
    communes = (data || []).map((c) => ({ id: c.id, name: c.name, nameAr: c.name_ar }))
  }
  return { wilayas: base.rows, communes, configured: base.configured }
}

async function orderNames(rows) {
  const codes = [...new Set(rows.map((r) => r.wilaya_code).filter(Boolean))]
  const ids = [...new Set(rows.map((r) => r.commune_id).filter(Boolean))]
  const wilayaMap = new Map()
  const communeMap = new Map()
  if (codes.length) {
    const { data } = await supabase.from('wilayas').select('code, name').in('code', codes)
    for (const w of data || []) wilayaMap.set(w.code, w.name)
  }
  if (ids.length) {
    const { data } = await supabase.from('communes').select('id, name').in('id', ids)
    for (const c of data || []) communeMap.set(c.id, c.name)
  }
  return rows.map((o) => toOrder(o, wilayaMap.get(o.wilaya_code), communeMap.get(o.commune_id)))
}

async function affiliateOrders(user, params, admin = false) {
  const status = str(params.get('status'), 20)
  const q = cleanSearch(str(params.get('q'), 80))
  const page = Math.max(Number(params.get('page')) || 1, 1)
  const perPage = Math.min(Math.max(Number(params.get('perPage')) || 25, 5), 100)

  let query = supabase
    .from('affiliate_orders')
    .select('*', { count: 'exact' })
    .order('created_at', { ascending: false })
    .range((page - 1) * perPage, page * perPage - 1)
  let statusQuery = supabase.from('affiliate_orders').select('status')
  if (!admin) {
    query = query.eq('affiliate_id', user.id)
    statusQuery = statusQuery.eq('affiliate_id', user.id)
  }
  if (status) query = query.eq('status', status)
  if (q) {
    query = query.or(
      `order_number.ilike.%${q}%,customer_name.ilike.%${q}%,customer_phone.ilike.%${q}%,product_name.ilike.%${q}%`,
    )
  }

  const [{ data, error, count }, { data: statusRows }] = await Promise.all([query, statusQuery.limit(5000)])
  if (error) throw new ApiError(error.message, 500)

  const rows = await orderNames(data || [])
  const counts = { new: 0, confirmed: 0, shipped: 0, delivered: 0, cancelled: 0, returned: 0 }
  for (const r of statusRows || []) counts[r.status] = (counts[r.status] || 0) + 1

  let affiliates = null
  if (admin) {
    const map = await usersById(rows.map((r) => r.affiliateId))
    affiliates = rows.map((r) => map.get(r.affiliateId) || null)
  }

  return {
    rows,
    affiliates,
    total: count || 0,
    page,
    perPage,
    pages: Math.max(1, Math.ceil((count || 0) / perPage)),
    counts,
  }
}

async function affiliateOrderDetail(id) {
  const { data, error } = await supabase.from('affiliate_orders').select('*').eq('id', Number(id)).maybeSingle()
  if (error) throw new ApiError(error.message, 500)
  if (!data) throw new ApiError('Commande introuvable.', 404)
  const { data: events } = await supabase
    .from('affiliate_order_events')
    .select('id, status, note, changed_by, changed_at')
    .eq('order_id', data.id)
    .order('changed_at')
  const [order] = await orderNames([data])
  return {
    order,
    events: (events || []).map((e) => ({ id: e.id, status: e.status, note: e.note, changedBy: e.changed_by, changedAt: e.changed_at })),
  }
}

async function affiliateCreateOrder(payload) {
  const { data, error } = await supabase.rpc('affiliate_create_order', {
    p_product_id: Number(payload.productId),
    p_quantity: Number(payload.quantity),
    p_sell_price: payload.sellPrice === '' || payload.sellPrice == null ? null : Number(payload.sellPrice),
    p_customer_name: str(payload.customerName, 120),
    p_customer_phone: str(payload.customerPhone, 30),
    p_wilaya_code: Number(payload.wilayaCode),
    p_commune_id: payload.communeId ? Number(payload.communeId) : null,
    p_delivery_type: str(payload.deliveryType, 10),
    p_address: str(payload.address, 400) || null,
    p_note: str(payload.note, 1000) || null,
    p_idempotency: str(payload.idempotency, 60) || null,
  })
  if (error) throw rpcError(error)
  return { order: data }
}

async function affiliateCancelOrder(id) {
  const { data, error } = await supabase.rpc('affiliate_cancel_order', { p_order_id: Number(id) })
  if (error) throw rpcError(error)
  return { order: data }
}

async function adminAffiliateOverview() {
  const [productsTotal, productsActive, orders, rates] = await Promise.all([
    supabase.from('affiliate_products').select('id', { count: 'exact', head: true }),
    supabase.from('affiliate_products').select('id', { count: 'exact', head: true }).eq('is_active', true),
    supabase.from('affiliate_orders').select('status, commission, commission_status'),
    supabase.from('delivery_rates').select('wilaya_code, price_office, price_home'),
  ])
  if (productsTotal.error) throw new ApiError(productsTotal.error.message, 500)
  if (productsActive.error) throw new ApiError(productsActive.error.message, 500)
  if (orders.error) throw new ApiError(orders.error.message, 500)

  const pTotal = productsTotal.count || 0
  const pActive = productsActive.count || 0
  const o = orders.data || []
  const statuses = { new: 0, confirmed: 0, shipped: 0, delivered: 0, cancelled: 0, returned: 0 }
  for (const row of o) statuses[row.status] = (statuses[row.status] || 0) + 1

  const commission = (list, key) =>
    list.filter((r) => r.commission_status === key).reduce((sum, r) => sum + Number(r.commission || 0), 0)

  return {
    stats: {
      products: pTotal,
      productsActive: pActive,
      productsInactive: Math.max(0, pTotal - pActive),
      orders: o.length,
      statuses,
      pendingCommission: commission(o, 'pending'),
      approvedCommission: commission(o, 'approved'),
      cancelledCommission: commission(o, 'cancelled'),
      wilayasConfigured: (rates.data || []).filter((r) => r.price_office != null || r.price_home != null).length,
      wilayasTotal: 69,
    },
  }
}

async function adminAffiliateProducts(params) {
  const q = cleanSearch(str(params.get('q'), 80))
  const active = params.get('active')
  const category = str(params.get('category'), 120)
  const page = Math.max(Number(params.get('page')) || 1, 1)
  const perPage = 25

  let query = supabase
    .from('affiliate_products')
    .select('*', { count: 'exact' })
    .order('name', { ascending: true })
    .range((page - 1) * perPage, page * perPage - 1)
  if (q) {
    const ors = [`name.ilike.%${q}%`, `category.ilike.%${q}%`, `subcategory.ilike.%${q}%`]
    if (/^\d+$/.test(q)) ors.push(`sawa9ly_id.eq.${q}`)
    query = query.or(ors.join(','))
  }
  if (active === '1') query = query.eq('is_active', true)
  if (active === '0') query = query.eq('is_active', false)
  if (category) query = query.eq('category', category)

  const { data, error, count } = await query
  if (error) throw new ApiError(error.message, 500)
  return {
    rows: (data || []).map(toProduct),
    total: count || 0,
    page,
    perPage,
    pages: Math.max(1, Math.ceil((count || 0) / perPage)),
  }
}

async function adminAffiliateImport(rows) {
  const list = arrayOf(rows).slice(0, 500)
  const { data, error } = await supabase.rpc('affiliate_import_products', { p_rows: list })
  if (error) throw rpcError(error)
  return data || { created: 0, updated: 0, skipped: [] }
}

async function adminAffiliateSetActive(payload) {
  const ids = arrayOf(payload.ids).map(Number).filter((n) => Number.isFinite(n) && n > 0)
  if (!ids.length) throw new ApiError('Sélectionnez au moins un produit.', 400)
  const { data, error } = await supabase.rpc('affiliate_set_products_active', {
    p_ids: ids.slice(0, 1000),
    p_active: payload.active !== false,
  })
  if (error) throw rpcError(error)
  return { updated: data || 0 }
}

async function adminAffiliateSetRates(rows) {
  const list = arrayOf(rows).slice(0, 200)
  const { data, error } = await supabase.rpc('affiliate_set_delivery_rates', { p_rows: list })
  if (error) throw rpcError(error)
  return { saved: data || 0 }
}

async function adminAffiliateSetStatus(id, payload) {
  const status = str(payload.status, 20)
  const { data, error } = await supabase.rpc('affiliate_set_order_status', {
    p_order_id: Number(id),
    p_status: status,
    p_note: str(payload.note, 500) || null,
  })
  if (error) throw rpcError(error)
  return { order: data }
}

async function adminAffiliateSummary() {
  const { data, error } = await supabase.rpc('affiliate_sales_summary')
  if (error) throw rpcError(error)
  return {
    rows: (data || []).map((r) => ({
      affiliateId: r.affiliate_id,
      email: r.email,
      fullName: r.full_name,
      ordersCount: r.orders_count,
      pendingCount: r.pending_count,
      approvedCount: r.approved_count,
      cancelledCount: r.cancelled_count,
      pendingAmount: Number(r.pending_amount || 0),
      approvedAmount: Number(r.approved_amount || 0),
    })),
  }
}

// ─── marché du gros : marché algérien ───────────────────────────────────────

const cleanMarcheLink = (raw) => {
  let url = String(raw || '').trim()
  if (!url) return null
  if (url.startsWith('//')) url = `https:${url}`
  else if (/^(t\.me|telegram\.me|chat\.whatsapp\.com|wa\.me|www\.)/i.test(url)) url = `https://${url}`
  return /^https?:\/\//i.test(url) ? url.slice(0, 1000) : null
}

// Les anciens imports sans colonne « lien » rangeaient le lien dans extra.
const linkFromExtra = (extra) => {
  if (!extra || typeof extra !== 'object') return null
  for (const [key, value] of Object.entries(extra)) {
    if (/lien|link|url|invit|whatsapp|telegram/i.test(key)) {
      const found = cleanMarcheLink(value)
      if (found) return found
    }
  }
  return null
}

const toMarcheGroup = (g) => {
  // Ancien import : le lien Telegram a été rangé dans la catégorie.
  const catIsUrl = /^(https?:\/\/|t\.me\/)/i.test(String(g.category || '').trim())
  const category = catIsUrl ? null : g.category
  return {
  id: g.id,
  name: g.name,
  category,
  description: g.description,
  image: g.image,
  price: g.price == null ? null : Number(g.price),
  supplier: g.supplier,
  phone: g.phone,
  link: cleanMarcheLink(g.link) || cleanMarcheLink(catIsUrl ? g.category : '') || linkFromExtra(g.extra),
  wilaya: g.wilaya,
  items: Array.isArray(g.items) ? g.items.filter(Boolean) : [],
  extra: g.extra && typeof g.extra === 'object' ? g.extra : {},
  isActive: g.is_active,
  sortOrder: g.sort_order,
  createdAt: g.created_at,
  updatedAt: g.updated_at,
  }
}

async function marcheGroups(params, admin = false) {
  const q = cleanSearch(str(params.get('q'), 80))
  const category = str(params.get('category'), 120)
  const page = Math.max(Number(params.get('page')) || 1, 1)
  const perPage = Math.min(Math.max(Number(params.get('perPage')) || (admin ? 100 : 24), 6), 100)

  let query = supabase
    .from('marche_groups')
    .select('*', { count: 'exact' })
    .order('sort_order', { ascending: true })
    .order('name', { ascending: true })
    .range((page - 1) * perPage, page * perPage - 1)
  if (!admin) query = query.eq('is_active', true)
  if (q) {
    query = query.or(
      `name.ilike.%${q}%,category.ilike.%${q}%,description.ilike.%${q}%,supplier.ilike.%${q}%,wilaya.ilike.%${q}%,link.ilike.%${q}%`,
    )
  }
  if (category) query = query.eq('category', category)

  const { data, error, count } = await query
  if (error) throw new ApiError(error.message, 500)

  let categories = []
  let activeQuery = supabase
    .from('marche_groups')
    .select('category')
    .not('category', 'is', null)
    .limit(2000)
  if (!admin) activeQuery = activeQuery.eq('is_active', true)
  const { data: catRows } = await activeQuery
  categories = [...new Set((catRows || [])
    .map((r) => r.category)
    .filter((c) => c && !/^(https?:\/\/|t\.me\/)/i.test(String(c).trim())))]
    .sort((a, b) => a.localeCompare(b, 'fr'))

  return {
    rows: (data || []).map(toMarcheGroup),
    total: count || 0,
    page,
    perPage,
    pages: Math.max(1, Math.ceil((count || 0) / perPage)),
    categories,
  }
}

async function adminMarcheImport(rows) {
  const list = arrayOf(rows).slice(0, 500)
  if (!list.length) throw new ApiError('Aucune ligne à importer.', 400)
  const clean = list
    .map((r) => {
      const name = str(r?.name, 200)
      if (!name) return null
      const price = r.price == null || r.price === '' ? null : Number(r.price)
      return {
        name,
        category: str(r.category, 120) || null,
        description: str(r.description, 4000) || null,
        image: /^https:\/\//i.test(String(r.image || '')) ? String(r.image) : null,
        price: Number.isFinite(price) && price >= 0 ? Math.round(price * 100) / 100 : null,
        supplier: str(r.supplier, 160) || null,
        phone: str(r.phone, 40) || null,
        link: cleanMarcheLink(r.link),
        wilaya: str(r.wilaya, 120) || null,
        items: Array.isArray(r.items) ? r.items.map((x) => String(x).slice(0, 160)).filter(Boolean).slice(0, 80) : [],
        extra: r.extra && typeof r.extra === 'object' && !Array.isArray(r.extra) ? r.extra : {},
        is_active: r.is_active !== false,
        sort_order: Number.isFinite(Number(r.sort_order)) ? Math.trunc(Number(r.sort_order)) : 0,
      }
    })
    .filter(Boolean)
  if (!clean.length) throw new ApiError('Aucune ligne valide dans ce lot.', 400)

  const names = [...new Set(clean.map((r) => r.name))]
  const existed = new Set()
  for (let i = 0; i < names.length; i += 100) {
    // eslint-disable-next-line no-await-in-loop
    const { data: existing, error: readError } = await supabase
      .from('marche_groups')
      .select('name')
      .in('name', names.slice(i, i + 100))
    if (readError) throw new ApiError(readError.message, 500)
    for (const row of existing || []) existed.add(row.name)
  }

  const { error } = await supabase.from('marche_groups').upsert(clean, { onConflict: 'name' })
  if (error) throw new ApiError(error.message, 500)

  const updated = clean.filter((r) => existed.has(r.name)).length
  return { created: clean.length - updated, updated, skipped: list.length - clean.length }
}

async function adminMarcheDelete(id) {
  const { error } = await supabase.from('marche_groups').delete().eq('id', Number(id))
  if (error) throw new ApiError(error.message, 500)
  return { ok: true }
}

// ─── admin ──────────────────────────────────────────────────────────────────

function adminOnly(user) {
  if (user?.role !== 'admin') throw new ApiError('Administrator access required', 403, 'not_admin')
}

// PostgREST filter syntax uses commas and parentheses, so strip them from the
// user's search text before building an `or` filter.
const cleanSearch = (value) => String(value || '').replace(/[%,()*\\]/g, ' ').trim()

const adminUser = (p) => ({
  ...toUser(p),
  role: p.role || 'user',
  isAdmin: p.role === 'admin',
  adminNote: p.admin_note || null,
})

async function adminOverview() {
  const { data, error } = await supabase.rpc('admin_overview')
  if (error) throw new ApiError(error.message, 500)
  return { stats: data || {} }
}

async function usersById(ids) {
  const unique = [...new Set((ids || []).filter(Boolean))]
  if (!unique.length) return new Map()
  const { data } = await supabase.from('profiles').select('id, email, full_name').in('id', unique)
  return new Map((data || []).map((p) => [p.id, { id: p.id, email: p.email, fullName: p.full_name }]))
}

async function adminUsers(params) {
  const q = cleanSearch(str(params.get('q'), 100))
  let query = supabase.from('profiles').select('*', { count: 'exact' }).order('created_at', { ascending: false }).limit(500)
  if (q) query = query.or(`email.ilike.%${q}%,full_name.ilike.%${q}%,company.ilike.%${q}%`)

  const { data, error, count } = await query
  if (error) throw new ApiError(error.message, 500)
  return { total: count ?? (data || []).length, users: (data || []).map(adminUser) }
}

async function adminSearches() {
  const { data, error } = await supabase.from('searches').select('*').order('id', { ascending: false }).limit(200)
  if (error) throw new ApiError(error.message, 500)
  const rows = data || []
  const users = await usersById(rows.map((r) => r.user_id))
  return {
    rows: rows.map((s) => ({
      id: s.id,
      label: s.label,
      provider: s.provider,
      mode: s.mode,
      country: s.country,
      region: s.region,
      resultsCount: s.results_count,
      creditsSpent: s.credits_spent,
      createdAt: s.created_at,
      user: users.get(s.user_id) || null,
    })),
  }
}

async function adminLeads(params) {
  const q = cleanSearch(str(params.get('q'), 100))
  const page = Math.max(Number(params.get('page')) || 1, 1)
  const perPage = 25

  let query = supabase
    .from('businesses')
    .select('*', { count: 'exact' })
    .order('id', { ascending: false })
    .range((page - 1) * perPage, page * perPage - 1)
  if (q) query = query.or(`name.ilike.%${q}%,city.ilike.%${q}%,category_label.ilike.%${q}%`)

  const { data, error, count } = await query
  if (error) throw new ApiError(error.message, 500)
  return {
    total: count || 0,
    page,
    perPage,
    pages: Math.max(1, Math.ceil((count || 0) / perPage)),
    rows: (data || []).map((b) => ({
      id: b.id,
      name: b.name,
      categoryLabel: b.category_label,
      city: b.city,
      country: b.country,
      phone: b.phone,
      website: b.website,
      source: b.source,
      sourceLabel: SOURCE_LABELS[b.source] || b.source,
      qualityScore: b.quality_score,
      firstSeenAt: b.first_seen_at,
    })),
  }
}

async function adminExports() {
  const { data, error } = await supabase.from('exports').select('*').order('id', { ascending: false }).limit(200)
  if (error) throw new ApiError(error.message, 500)
  const rows = data || []
  const users = await usersById(rows.map((r) => r.user_id))
  return {
    rows: rows.map((e) => ({
      id: e.id,
      format: e.format,
      scope: e.scope,
      scopeLabel: e.scope_label,
      leadsCount: e.leads_count,
      filename: e.filename,
      provider: e.provider,
      createdAt: e.created_at,
      user: users.get(e.user_id) || null,
    })),
  }
}

async function adminDelete(table, id) {
  const { error } = await supabase.from(table).delete().eq('id', Number(id))
  if (error) throw new ApiError(error.message, 500)
  return { ok: true }
}

// ─── formatting helpers used by the pages ───────────────────────────────────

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

export const fmtDA = (n) =>
  `${Number(n || 0).toLocaleString('fr-FR', { minimumFractionDigits: 0, maximumFractionDigits: 2 })} DA`

export function downloadCsv(filename, headers, rows) {
  const cell = (value) => {
    const s = value == null ? '' : String(value)
    return /[",;\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  const body = [headers.map(cell).join(',')]
  for (const row of rows) body.push(row.map(cell).join(','))
  const blob = new Blob(['\uFEFF' + body.join('\r\n') + '\r\n'], { type: 'text/csv;charset=utf-8' })
  triggerDownload(blob, filename)
}

export const providerLabel = (id) => (id ? 'Live data' : '—')
