// Google Places API (New) — Text Search.
// Official endpoint: https://places.googleapis.com/v1/places:searchText
// The key comes from GOOGLE_PLACES_API_KEY, or from the caller (desktop app).
// Only fields returned by Google are stored; nothing is invented.

import { categoryLabel } from '../../shared/categories.js'

export const key = 'google_places'
export const label = 'Google Places API'
export const license = 'Google Maps Platform Terms of Service'
export const allowsCommercialExport = true

const SEARCH_URL = 'https://places.googleapis.com/v1/places:searchText'
const DETAILS_URL = 'https://places.googleapis.com/v1/places/'

const FIELDS = [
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

const SEARCH_MASK = FIELDS.map((f) => `places.${f}`).join(',')
const DETAILS_MASK = FIELDS.join(',')

const today = () => new Date().toISOString().slice(0, 10)

export function apiKey(explicit) {
  const fromEnv = typeof process !== 'undefined' ? process.env?.GOOGLE_PLACES_API_KEY : ''
  return String(explicit || fromEnv || '').trim()
}

export function isConfigured(explicit) {
  return Boolean(apiKey(explicit))
}

function component(place, type) {
  const hit = (place.addressComponents || []).find((c) => (c.types || []).includes(type))
  return hit?.longText || hit?.shortText || null
}

function inferCategory(text, selected = []) {
  const needle = String(text || '').toLowerCase()
  if (!needle) return selected[0] || 'custom'
  for (const cat of selected) {
    const label = categoryLabel(cat).toLowerCase()
    if (needle.includes(label) || label.includes(needle)) return cat
  }
  return selected[0] || 'custom'
}

function toRecord(place, ctx) {
  const cat = ctx.categoryKey || inferCategory(place.primaryTypeDisplayName?.text, ctx.categories)
  const closed = place.businessStatus && place.businessStatus !== 'OPERATIONAL'
  return {
    source: 'google_places',
    source_id: place.id,
    name: place.displayName?.text || '',
    category_key: cat,
    category_label: place.primaryTypeDisplayName?.text || categoryLabel(cat),
    country: component(place, 'country') || ctx.country || null,
    region: component(place, 'administrative_area_level_1') || ctx.region || null,
    city:
      component(place, 'locality') ||
      component(place, 'postal_town') ||
      component(place, 'administrative_area_level_2') ||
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
    verification_note: `Read from Google Places on ${today()}.${closed ? ` Business status: ${place.businessStatus}.` : ''}`,
    last_verified_at: new Date().toISOString(),
    raw: place,
  }
}

async function callSearch(token, body) {
  const res = await fetch(SEARCH_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Goog-Api-Key': token,
      'X-Goog-FieldMask': SEARCH_MASK,
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(Number(process.env.GOOGLE_PLACES_TIMEOUT_MS || 20000)),
  })
  const text = await res.text()
  if (!res.ok) {
    let detail = text
    try {
      const parsed = JSON.parse(text)
      detail = parsed?.error?.message || text
    } catch {
      /* keep raw text */
    }
    throw new Error(`HTTP ${res.status}: ${String(detail).slice(0, 200)}`)
  }
  return JSON.parse(text)
}

export async function search({
  country,
  region,
  cities = [],
  categories = [],
  keyword,
  customCategory,
  limit = 25,
  apiKey: explicitKey,
}) {
  const token = apiKey(explicitKey)
  if (!token) throw new Error('GOOGLE_PLACES_API_KEY is not set')

  const place = [cities[0], region, country].filter(Boolean).join(', ')
  if (!place) throw new Error('A city is required for a Google Places search')

  const freeText = customCategory || keyword
  const terms = freeText
    ? [{ term: freeText, categoryKey: categories[0] || 'custom' }]
    : (categories.length ? categories : ['custom']).map((cat) => ({ term: categoryLabel(cat), categoryKey: cat }))

  const perTerm = Math.min(Math.max(Math.ceil(limit / terms.length), 1), 60)
  const records = []
  const seen = new Set()
  const failures = []

  for (const { term, categoryKey } of terms) {
    try {
      let pageToken = null
      let fetched = 0
      do {
        const body = { textQuery: `${term} in ${place}`, pageSize: 20, languageCode: 'en' }
        if (pageToken) body.pageToken = pageToken
        const data = await callSearch(token, body)
        for (const found of data.places || []) {
          if (!found?.id || seen.has(found.id)) continue
          seen.add(found.id)
          records.push(toRecord(found, { country, region, city: cities[0], categories, categoryKey }))
          fetched += 1
          if (fetched >= perTerm || records.length >= limit) break
        }
        pageToken = data.nextPageToken || null
      } while (pageToken && fetched < perTerm && records.length < limit)
    } catch (err) {
      failures.push(`${term}: ${err.message}`)
    }
    if (records.length >= limit) break
  }

  if (records.length === 0 && failures.length) {
    throw new Error(`Google Places query failed (${failures.join('; ')})`)
  }

  return {
    provider: 'google_places',
    mode: 'live',
    records,
    note: records.length
      ? `Live data from the Google Places API. ${records.length} business record(s) found for “${place}”. Phone and website come from Google when the business publishes them.`
      : `The Google Places API returned no business for “${place}”. Try another category, a larger city or a keyword.`,
    attribution: 'Business data from Google Maps Platform (Google Places API).',
  }
}

/** Reads one place again (used by the "refresh from source" action). */
export async function placeDetails({ placeId, apiKey: explicitKey }) {
  const token = apiKey(explicitKey)
  if (!token) throw new Error('GOOGLE_PLACES_API_KEY is not set')
  if (!placeId) throw new Error('This lead has no Google place id')

  const url = `${DETAILS_URL}${encodeURIComponent(placeId)}?languageCode=en`
  const res = await fetch(url, {
    headers: { 'X-Goog-Api-Key': token, 'X-Goog-FieldMask': DETAILS_MASK },
    signal: AbortSignal.timeout(Number(process.env.GOOGLE_PLACES_TIMEOUT_MS || 20000)),
  })
  const text = await res.text()
  if (!res.ok) throw new Error(`Google Places details failed (HTTP ${res.status})`)
  const place = JSON.parse(text)

  return {
    name: place.displayName?.text || null,
    phone: place.nationalPhoneNumber || place.internationalPhoneNumber || null,
    website: place.websiteUri || null,
    address: place.formattedAddress || null,
    city: component(place, 'locality') || component(place, 'postal_town') || null,
    category: place.primaryTypeDisplayName?.text || null,
    status: place.businessStatus || null,
    sourceUrl: place.googleMapsUri || null,
    raw: place,
  }
}
