// Live OpenStreetMap discovery executed in the renderer (no server needed).
//
// Photon (photon.komoot.io) indexes OSM places and accepts an osm_tag filter, so
// it works without an API key. Licence: ODbL 1.0 — © OpenStreetMap contributors.
// Only fields actually present in OSM are used; nothing is invented.

import { categoryLabel } from './catalog.js'

const PHOTON_URL = (import.meta.env.VITE_PHOTON_URL || 'https://photon.komoot.io').replace(/\/$/, '')
const OSM_API = (import.meta.env.VITE_OSM_API_URL || 'https://api.openstreetmap.org/api/0.6').replace(/\/$/, '')
const RADIUS_M = Number(import.meta.env.VITE_PHOTON_RADIUS_M || 8000)
const MAX_REQUESTS = 4
const MIN_GAP_MS = 700

const TAGS = {
  restaurants: { tag: 'amenity:restaurant', query: 'restaurant', alt: 'cafe' },
  hotels: { tag: 'tourism:hotel', query: 'hotel' },
  dentists: { tag: 'amenity:dentist', query: 'dentist' },
  clinics: { tag: 'amenity:clinic', query: 'clinic' },
  real_estate: { tag: 'office:estate_agent', query: 'real estate' },
  car_dealerships: { tag: 'shop:car', query: 'car' },
  construction: { tag: 'office:construction_company', query: 'construction' },
  beauty_salons: { tag: 'shop:beauty', query: 'beauty' },
  gyms: { tag: 'leisure:fitness_centre', query: 'gym' },
  retail: { tag: 'shop:clothes', query: 'clothes', alt: 'boutique' },
  marketing: { tag: 'office:advertising_agency', query: 'advertising', alt: 'marketing' },
}

const OSM_TYPE = { N: 'node', W: 'way', R: 'relation' }

let lastCall = 0

async function pause() {
  const wait = Math.max(0, lastCall + MIN_GAP_MS - Date.now())
  if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait))
  lastCall = Date.now()
}

function bboxFor(lat, lon) {
  const dLat = RADIUS_M / 111320
  const dLon = RADIUS_M / (111320 * Math.max(0.2, Math.cos((lat * Math.PI) / 180)))
  return { values: [lon - dLon, lat - dLat, lon + dLon, lat + dLat].map((v) => v.toFixed(6)), lat, lon, dLat, dLon }
}

async function call(params) {
  await pause()
  const url = new URL(`${PHOTON_URL}/api/`)
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, v)
  }
  const res = await fetch(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(20000) })
  if (!res.ok) throw new Error(`Photon responded with HTTP ${res.status}`)
  const body = await res.json()
  if (!body || !Array.isArray(body.features)) throw new Error('Photon returned an unexpected payload')
  return body.features
}

async function locate(city, region, country) {
  const query = [city, region, country].filter(Boolean).join(', ')
  if (!query) throw new Error('A city is required for a live search')
  const features = await call({ q: query, limit: 1, lang: 'en' })
  const first = features[0]
  if (!first?.geometry?.coordinates) throw new Error(`Location “${query}” could not be found`)
  const [lon, lat] = first.geometry.coordinates
  return { lat, lon, display: first.properties?.name || query }
}

export async function searchPhoton({ country, region, cities = [], categories = [], keyword, customCategory, limit = 25 }) {
  const place = await locate(cities[0] || '', region, country)
  const box = bboxFor(place.lat, place.lon)

  const wanted = categories.length ? categories.slice(0, MAX_REQUESTS) : []
  const plans = wanted.length
    ? wanted.map((cat) => ({
      catKey: cat,
      tag: TAGS[cat]?.tag,
      query: customCategory || keyword || TAGS[cat]?.query || categoryLabel(cat).toLowerCase(),
      alt: TAGS[cat]?.alt,
    }))
    : [{ catKey: 'custom', tag: undefined, query: customCategory || keyword || 'business' }]

  const perRequest = Math.min(Math.max(Math.ceil(limit / plans.length), 5), 30)
  const records = []
  const seen = new Set()
  const failures = []

  for (const plan of plans) {
    try {
      let features = await call({ q: plan.query, limit: perRequest, bbox: box.values.join(','), osm_tag: plan.tag, lang: 'en' })
      if (features.length === 0 && plan.alt) {
        features = await call({ q: plan.alt, limit: perRequest, bbox: box.values.join(','), osm_tag: plan.tag, lang: 'en' })
      }
      for (const feature of features) {
        const props = feature.properties || {}
        const [lon, lat] = feature.geometry?.coordinates || []
        if (!props.name || typeof lat !== 'number') continue
        if (Math.abs(lat - box.lat) > box.dLat * 1.5 || Math.abs(lon - box.lon) > box.dLon * 1.5) continue

        const osmType = OSM_TYPE[props.osm_type] || String(props.osm_type || '').toLowerCase()
        const sourceId = `${osmType}/${props.osm_id}`
        if (seen.has(sourceId)) continue
        seen.add(sourceId)

        const catKey = plan.catKey === 'custom'
          ? inferCategory(props.osm_key, props.osm_value, categories)
          : plan.catKey
        const street = [props.housenumber, props.street].filter(Boolean).join(' ')

        records.push({
          source: 'photon',
          source_id: sourceId,
          name: props.name,
          category_key: catKey,
          category_label: catKey === 'custom'
            ? [props.osm_key, props.osm_value].filter(Boolean).join(':') || 'Business'
            : categoryLabel(catKey),
          country: props.country || country || null,
          region: props.state || region || null,
          city: props.city || cities[0] || null,
          address: street
            ? [street, props.postcode].filter(Boolean).join(', ')
            : [props.locality, props.district].filter(Boolean).join(', ') || null,
          phone: null,
          email: null,
          website: null,
          latitude: lat,
          longitude: lon,
          source_url: `https://www.openstreetmap.org/${sourceId}`,
          verification_status: 'source_verified',
          verification_note: `Record confirmed in OpenStreetMap on ${new Date().toISOString().slice(0, 10)}. No phone, email or website is published in the source entry.`,
          last_verified_at: new Date().toISOString(),
          raw: props,
        })
        if (records.length >= limit) break
      }
    } catch (err) {
      failures.push(`${plan.catKey}: ${err.message}`)
    }
    if (records.length >= limit) break
  }

  if (records.length === 0 && failures.length === plans.length) {
    throw new Error(`Photon query failed (${failures.join('; ')})`)
  }

  await enrichContacts(records)

  return {
    provider: 'photon',
    mode: 'live',
    records,
    note: records.length
      ? `Live data from OpenStreetMap via Photon (ODbL). ${records.length} business record(s) found near ${place.display}. Contact details are only present when published in OpenStreetMap.`
      : `Live Photon query found no matching business near ${place.display}. Try another category, a larger city or a keyword.`,
    attribution: '© OpenStreetMap contributors (ODbL)',
  }
}

export async function searchDemo({ country, region, cities = [], categories = [], keyword, limit = 25 }) {
  const cityList = cities.length ? cities : ['Sample City']
  const catList = categories.length ? categories : ['restaurants', 'hotels', 'dentists']
  const records = []

  for (const city of cityList) {
    for (const cat of catList) {
      const perCat = Math.max(1, Math.floor(limit / (cityList.length * catList.length)))
      for (let i = 1; i <= Math.min(perCat, 12); i++) {
        records.push({
          source: 'demo',
          source_id: `demo:${country || 'XX'}:${city}:${cat}:${i}`,
          name: `[Demo] ${categoryLabel(cat)} ${city} #${i}`,
          category_key: cat,
          category_label: categoryLabel(cat),
          country: country || null,
          region: region || null,
          city,
          address: null,
          phone: null,
          email: null,
          website: null,
          latitude: null,
          longitude: null,
          source_url: null,
          verification_status: 'demo',
          verification_note: 'Demo record generated by FindThem. Not a real business; contains no contact data.',
          last_verified_at: null,
          raw: { demo: true, keyword: keyword || null },
        })
      }
    }
  }

  return {
    provider: 'demo',
    mode: 'demo',
    records: records.slice(0, limit),
    note: 'Demo mode is active: these are sample records, not real businesses. No phone, email, website or address is fabricated. Connect OpenStreetMap (default) or a licensed data API for live data.',
  }
}

/** `auto`: try Photon, fall back to clearly labelled demo records. */
export async function runSearch(params) {
  try {
    const result = await searchPhoton(params)
    if (result.records.length > 0) return result
    const fallback = await searchDemo(params)
    return {
      ...fallback,
      note: `Photon returned no records near the requested place. Clearly labelled demo records are shown instead. ${fallback.note}`,
    }
  } catch (err) {
    const fallback = await searchDemo(params)
    return {
      ...fallback,
      note: `No live source returned records (${err.message}). Clearly labelled demo records are shown instead. ${fallback.note}`,
    }
  }
}

// ─── OSM contact enrichment ─────────────────────────────────────────────────

function throttle(gap = 120) {
  const wait = Math.max(0, lastCall + gap - Date.now())
  lastCall = Date.now() + wait
  return wait > 0 ? new Promise((resolve) => setTimeout(resolve, wait)) : Promise.resolve()
}

export async function fetchOsmElement(sourceId) {
  const [type, id] = String(sourceId || '').split('/')
  if (!type || !id || !['node', 'way', 'relation'].includes(type)) return null
  await throttle()
  const res = await fetch(`${OSM_API}/${type}/${id}.json`, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(8000) })
  if (!res.ok) return null
  const body = await res.json().catch(() => null)
  const element = body?.elements?.[0]
  if (!element) return null
  return { tags: element.tags || {}, timestamp: element.timestamp || null, lat: element.lat ?? element.center?.lat ?? null, lon: element.lon ?? element.center?.lon ?? null }
}

function pick(tags, keys) {
  for (const key of keys) {
    const value = tags[key]
    if (value && String(value).trim()) return String(value).trim()
  }
  return null
}

function normalizeWebsite(raw) {
  if (!raw) return null
  const value = String(raw).trim()
  if (!value || value.includes(' ')) return null
  if (/^https?:\/\//i.test(value)) return value
  if (/^[\w.-]+\.[a-z]{2,}/i.test(value)) return `https://${value}`
  return null
}

export function contactFromTags(tags = {}) {
  const street = [pick(tags, ['addr:housenumber', 'contact:housenumber']), pick(tags, ['addr:street', 'contact:street'])]
    .filter(Boolean)
    .join(' ')
  const postcode = pick(tags, ['addr:postcode', 'contact:postcode'])
  const address = pick(tags, ['addr:full']) || (street ? [street, postcode].filter(Boolean).join(', ') : null)
  return {
    phone: pick(tags, ['phone', 'contact:phone', 'contact:mobile', 'mobile']),
    email: pick(tags, ['email', 'contact:email']),
    website: normalizeWebsite(pick(tags, ['website', 'contact:website', 'url', 'contact:url'])),
    address,
    city: pick(tags, ['addr:city', 'contact:city']),
    postcode,
  }
}

export const osmObjectUrl = (sourceId) => `https://www.openstreetmap.org/${sourceId}`

async function enrichContacts(records) {
  const max = Math.min(15, records.length)
  const budget = Date.now() + 12000
  for (let i = 0; i < max; i++) {
    if (Date.now() > budget) break
    const record = records[i]
    try {
      const element = await fetchOsmElement(record.source_id)
      if (!element) continue
      const contact = contactFromTags(element.tags)
      if (contact.phone) record.phone = contact.phone
      if (contact.email) record.email = contact.email
      if (contact.website) record.website = contact.website
      if (contact.address) record.address = contact.address
      if (contact.city) record.city = contact.city
      const extras = []
      if (contact.phone) extras.push('phone')
      if (contact.email) extras.push('email')
      if (contact.website) extras.push('website')
      if (extras.length) {
        record.verification_note = `Confirmed in OpenStreetMap on ${new Date().toISOString().slice(0, 10)}. Published contact details found: ${extras.join(', ')}.`
      }
      record.raw = element.tags
    } catch {
      /* keep the record as-is */
    }
  }
}

function inferCategory(osmKey, osmValue, selected) {
  for (const cat of selected) {
    const candidate = TAGS[cat]
    if (candidate && candidate.tag === `${osmKey}:${osmValue}`) return cat
  }
  return 'custom'
}
