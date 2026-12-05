// OpenStreetMap provider (Overpass API + Nominatim geocoding).
// Licence: ODbL 1.0 — attribution is required and included in exports.
// Only fields actually present in OSM are returned; nothing is inferred.

import { categoryLabel } from '../plans.js'
import { get, run, now } from '../db.js'

export const key = 'overpass'
export const label = 'OpenStreetMap (Overpass API)'
export const license = 'ODbL 1.0 — © OpenStreetMap contributors'
export const allowsCommercialExport = true

const UA = process.env.PROVIDER_USER_AGENT || 'FindThemBot/1.0 (+https://leadatlas.example/bot)'
const CACHE_DAYS = 30
const RADIUS_M = Number(process.env.OVERPASS_RADIUS_M || 3000)

// Public Overpass instances, tried in order: one instance being down must not
// take the whole discovery feature offline. `regional` instances only hold a
// national extract, so an empty answer from them proves nothing.
const DEFAULT_ENDPOINTS = [
  { url: 'https://overpass-api.de/api/interpreter', regional: false },
  { url: 'https://maps.mail.ru/osm/tools/overpass/api/interpreter', regional: false },
  { url: 'https://overpass.osm.ch/api/interpreter', regional: true },
]

const ENDPOINTS = process.env.OVERPASS_URL || process.env.OVERPASS_URLS
  ? [
    process.env.OVERPASS_URL,
    ...(process.env.OVERPASS_URLS || '').split(',').map((value) => value.trim()),
  ].filter(Boolean).map((url) => ({ url, regional: false }))
  : DEFAULT_ENDPOINTS

const FILTERS = {
  restaurants: ['amenity=restaurant', 'amenity=cafe', 'amenity=fast_food'],
  hotels: ['tourism=hotel', 'tourism=guest_house', 'tourism=apartment'],
  dentists: ['amenity=dentist', 'healthcare=dentist'],
  clinics: ['amenity=clinic', 'amenity=doctors', 'healthcare=clinic'],
  real_estate: ['office=estate_agent', 'office=property_management'],
  car_dealerships: ['shop=car', 'shop=car_repair'],
  construction: ['office=construction_company', 'craft=builder', 'craft=carpenter'],
  beauty_salons: ['shop=beauty', 'shop=hairdresser', 'amenity=beauty'],
  gyms: ['leisure=fitness_centre', 'leisure=sports_centre'],
  retail: ['shop=clothes', 'shop=supermarket', 'shop=furniture', 'shop=electronics', 'shop=shoes', 'shop=hardware'],
  marketing: ['office=advertising_agency', 'office=marketing', 'office=branding'],
}

const TAG_TO_CATEGORY = {
  'amenity=restaurant': 'restaurants', 'amenity=cafe': 'restaurants', 'amenity=fast_food': 'restaurants',
  'tourism=hotel': 'hotels', 'tourism=guest_house': 'hotels', 'tourism=apartment': 'hotels',
  'amenity=dentist': 'dentists', 'healthcare=dentist': 'dentists',
  'amenity=clinic': 'clinics', 'amenity=doctors': 'clinics', 'healthcare=clinic': 'clinics',
  'office=estate_agent': 'real_estate', 'office=property_management': 'real_estate',
  'shop=car': 'car_dealerships', 'shop=car_repair': 'car_dealerships',
  'office=construction_company': 'construction', 'craft=builder': 'construction', 'craft=carpenter': 'construction',
  'shop=beauty': 'beauty_salons', 'shop=hairdresser': 'beauty_salons', 'amenity=beauty': 'beauty_salons',
  'leisure=fitness_centre': 'gyms', 'leisure=sports_centre': 'gyms',
  'shop=clothes': 'retail', 'shop=supermarket': 'retail', 'shop=furniture': 'retail',
  'shop=electronics': 'retail', 'shop=shoes': 'retail', 'shop=hardware': 'retail',
  'office=advertising_agency': 'marketing', 'office=marketing': 'marketing', 'office=branding': 'marketing',
}

export function isConfigured() {
  return process.env.OVERPASS_DISABLED !== '1'
}

async function cached(key, ttlDays, produce) {
  const hit = get('SELECT payload, created_at FROM geo_cache WHERE key = ?', [key])
  if (hit && Date.now() - new Date(hit.created_at).getTime() < ttlDays * 86400000) {
    return JSON.parse(hit.payload)
  }
  const value = await produce()
  run(
    'INSERT INTO geo_cache (key, payload, created_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET payload = excluded.payload, created_at = excluded.created_at',
    [key, JSON.stringify(value), now()],
  )
  return value
}

export async function geocode(city, country) {
  const cacheKey = `geocode:${city}|${country}`.toLowerCase()
  return cached(cacheKey, CACHE_DAYS, async () => {
    const url = new URL('https://nominatim.openstreetmap.org/search')
    url.searchParams.set('city', city)
    if (country) url.searchParams.set('country', country)
    url.searchParams.set('format', 'jsonv2')
    url.searchParams.set('limit', '1')
    const res = await fetch(url, {
      headers: { 'User-Agent': UA, Accept: 'application/json' },
      signal: AbortSignal.timeout(20000),
    })
    if (!res.ok) throw new Error(`Geocoding failed (HTTP ${res.status})`)
    const rows = await res.json()
    if (!Array.isArray(rows) || rows.length === 0) throw new Error(`Location “${city}” could not be geocoded`)
    return { lat: Number(rows[0].lat), lon: Number(rows[0].lon), display: rows[0].display_name }
  })
}

function buildQuery(lat, lon, categories, keyword) {
  const parts = []
  for (const cat of categories) {
    for (const filter of FILTERS[cat] || []) {
      const [k, v] = filter.split('=')
      parts.push(`nwr["${k}"="${v}"]["name"](around:${RADIUS_M},${lat},${lon});`)
    }
  }
  if (keyword) {
    const safe = keyword.replace(/["\\]/g, ' ').slice(0, 60)
    parts.push(`nwr["name"~"${safe}",i](around:${RADIUS_M},${lat},${lon});`)
  }
  if (parts.length === 0) {
    parts.push(`nwr["shop"]["name"](around:${RADIUS_M},${lat},${lon});`)
  }
  return `[out:json][timeout:25];\n(\n  ${parts.join('\n  ')}\n);\nout tags center 150;`
}

function pick(tags, keys) {
  for (const k of keys) {
    if (tags[k]) return String(tags[k]).trim()
  }
  return null
}

function normalizeWebsite(raw) {
  if (!raw) return null
  const v = String(raw).trim()
  if (!v || v.includes(' ')) return null
  if (/^https?:\/\//i.test(v)) return v
  if (/^[\w.-]+\.[a-z]{2,}/i.test(v)) return `https://${v}`
  return null
}

function categorize(tags) {
  for (const [k, v] of Object.entries(tags)) {
    const mapped = TAG_TO_CATEGORY[`${k}=${v}`]
    if (mapped) return mapped
  }
  if (tags.office) return 'custom'
  return 'custom'
}

export async function search({ country, region, cities = [], categories = [], keyword, limit = 25 }) {
  if (!isConfigured()) throw new Error('OpenStreetMap provider is disabled by configuration (OVERPASS_DISABLED=1)')
  const city = (cities[0] || '').trim()
  if (!city) throw new Error('A city is required for the OpenStreetMap provider')

  const geo = await geocode(city, country)
  const query = buildQuery(geo.lat, geo.lon, categories, keyword)

  let elements = null
  let answeredBy = null
  const errors = []
  const deadline = Date.now() + Number(process.env.OVERPASS_TOTAL_TIMEOUT_MS || 30000)

  for (const { url: endpoint, regional } of ENDPOINTS) {
    const remaining = deadline - Date.now()
    if (remaining < 3000) {
      errors.push(`${new URL(endpoint).host}: skipped (time budget exhausted)`)
      continue
    }
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'User-Agent': UA,
          'Content-Type': 'application/x-www-form-urlencoded',
          Accept: 'application/json',
        },
        body: new URLSearchParams({ data: query }).toString(),
        signal: AbortSignal.timeout(Math.min(remaining, 25000)),
      })
      if (!res.ok) {
        errors.push(`${new URL(endpoint).host}: HTTP ${res.status}`)
        continue
      }
      const text = await res.text()
      if (!text.trim().startsWith('{')) {
        const detail = text.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 160)
        errors.push(`${new URL(endpoint).host}: ${detail || 'unexpected response'}`)
        continue
      }
      const parsed = JSON.parse(text)
      if (!Array.isArray(parsed.elements)) {
        errors.push(`${new URL(endpoint).host}: response without elements`)
        continue
      }
      // Some public instances only carry a regional extract and answer an empty
      // list for the rest of the world — keep looking instead of returning nothing.
      if (parsed.elements.length === 0) {
        if (!regional) answeredBy = answeredBy || new URL(endpoint).host
        errors.push(`${new URL(endpoint).host}: no records${regional ? ' (regional extract)' : ''}`)
        continue
      }
      elements = parsed.elements
      answeredBy = new URL(endpoint).host
      break
    } catch (err) {
      errors.push(`${new URL(endpoint).host}: ${err.name === 'TimeoutError' ? 'timeout' : err.message}`)
    }
  }

  if (elements === null && !answeredBy) {
    throw new Error(`OpenStreetMap query failed (${errors.join('; ')})`)
  }
  elements = elements || []

  const seen = new Set()
  const records = []
  for (const el of elements) {
    const tags = el.tags || {}
    const name = tags.name || tags['name:en']
    if (!name) continue
    const sourceId = `${el.type}/${el.id}`
    if (seen.has(sourceId)) continue
    seen.add(sourceId)

    const catKey = categories.includes(categorize(tags)) ? categorize(tags) : categorize(tags)
    const houseNumber = tags['addr:housenumber']
    const street = tags['addr:street']
    const address =
      tags['addr:full'] ||
      [houseNumber, street].filter(Boolean).join(' ') ||
      [tags['addr:place'], tags['addr:city']].filter(Boolean).join(', ') ||
      null

    records.push({
      source: 'overpass',
      source_id: sourceId,
      name,
      category_key: catKey,
      category_label: catKey === 'custom' ? tags.shop || tags.office || tags.amenity || categoryLabel(catKey) : categoryLabel(catKey),
      country: country || tags['addr:country'] || null,
      region: tags['addr:state'] || tags['addr:province'] || region || null,
      city: tags['addr:city'] || city,
      address,
      phone: pick(tags, ['phone', 'contact:phone', 'contact:mobile']),
      email: pick(tags, ['email', 'contact:email']),
      website: normalizeWebsite(pick(tags, ['website', 'contact:website', 'url'])),
      latitude: el.lat ?? el.center?.lat ?? null,
      longitude: el.lon ?? el.center?.lon ?? null,
      source_url: `https://www.openstreetmap.org/${el.type}/${el.id}`,
      verification_status: 'source_verified',
      verification_note: `Record confirmed in OpenStreetMap on ${new Date().toISOString().slice(0, 10)}.`,
      last_verified_at: now(),
      raw: tags,
    })
    if (records.length >= Math.min(limit, 400)) break
  }

  return {
    provider: 'overpass',
    mode: 'live',
    records,
    note: records.length
      ? `Live data from OpenStreetMap (ODbL) via ${answeredBy}. ${records.length} business record(s) returned for ${geo.display || city}.`
      : `Live query via ${answeredBy} found no matching business near ${geo.display || city}. Try a larger city, another category or a keyword.`,
    attribution: '© OpenStreetMap contributors (ODbL)',
  }
}
