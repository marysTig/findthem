// Live OpenStreetMap search through Photon (photon.komoot.io).
//
// Photon indexes OpenStreetMap places (including businesses) and can be filtered
// by OSM tag, which makes it a practical, key-less live source when the public
// Overpass instances are unavailable. Licence: ODbL 1.0 — © OpenStreetMap
// contributors. Only fields present in OSM are returned: Photon does not expose
// phone/email/website, so those stay empty rather than being invented.

import { categoryLabel } from '../plans.js'
import { contactFromTags, fetchOsmElement } from './osm.js'

export const key = 'photon'
export const label = 'OpenStreetMap (Photon)'
export const license = 'ODbL 1.0 — © OpenStreetMap contributors'
export const allowsCommercialExport = true

const BASE = (process.env.PHOTON_URL || 'https://photon.komoot.io').replace(/\/$/, '')
const UA = process.env.PROVIDER_USER_AGENT || 'FindThemBot/1.0'
const RADIUS_M = Number(process.env.PHOTON_RADIUS_M || 8000)
const MAX_REQUESTS = Number(process.env.PHOTON_MAX_REQUESTS || 4)
const MIN_GAP_MS = Number(process.env.PHOTON_MIN_GAP_MS || 700)

// One primary OSM tag per category (Photon accepts a single osm_tag per call).
// Photon matches the free-text query against business names, so these queries use
// the wording that actually appears in OSM names ("real estate", not "estate agent").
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

export function isConfigured() {
  return process.env.PHOTON_DISABLED !== '1'
}

let lastCall = 0

async function pause() {
  const wait = Math.max(0, lastCall + MIN_GAP_MS - Date.now())
  if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait))
  lastCall = Date.now()
}

function bboxFor(lat, lon) {
  const dLat = RADIUS_M / 111320
  const dLon = RADIUS_M / (111320 * Math.max(0.2, Math.cos((lat * Math.PI) / 180)))
  return {
    values: [lon - dLon, lat - dLat, lon + dLon, lat + dLat].map((v) => v.toFixed(6)),
    lat,
    lon,
    dLat,
    dLon,
  }
}

async function call(params) {
  await pause()
  const url = new URL(`${BASE}/api/`)
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, v)
  }
  const res = await fetch(url, {
    headers: { 'User-Agent': UA, Accept: 'application/json' },
    signal: AbortSignal.timeout(Number(process.env.PHOTON_TIMEOUT_MS || 20000)),
  })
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

export async function search({ country, region, cities = [], categories = [], keyword, customCategory, limit = 25 }) {
  if (!isConfigured()) throw new Error('Photon provider is disabled by configuration (PHOTON_DISABLED=1)')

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
    : [{
      catKey: 'custom',
      tag: undefined,
      query: customCategory || keyword || 'business',
    }]

  const perRequest = Math.min(Math.max(Math.ceil(limit / plans.length), 5), 30)
  const records = []
  const seen = new Set()
  const failures = []

  for (const plan of plans) {
    try {
      let features = await call({
        q: plan.query,
        limit: perRequest,
        bbox: box.values.join(','),
        osm_tag: plan.tag,
        lang: 'en',
      })
      // A tag can be right while the wording matches nothing: try the fallback term once.
      if (features.length === 0 && plan.alt) {
        features = await call({
          q: plan.alt,
          limit: perRequest,
          bbox: box.values.join(','),
          osm_tag: plan.tag,
          lang: 'en',
        })
      }
      for (const feature of features) {
        const props = feature.properties || {}
        const coords = feature.geometry?.coordinates || []
        const [lon, lat] = coords
        if (!props.name || typeof lat !== 'number') continue
        // bbox is only a bias for Photon: drop hits far outside the requested area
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
          _osmProps: props,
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

/**
 * Photon does not return contact tags, so the OSM object itself is read for the
 * first N results. Failures are ignored: the lead keeps the data it already had.
 */
async function enrichContacts(records) {
  const max = Math.min(Number(process.env.PHOTON_ENRICH_MAX || 15), records.length)
  const budget = Date.now() + Number(process.env.PHOTON_ENRICH_BUDGET_MS || 12000)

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
      if (element.timestamp) {
        record.verification_note = `Confirmed in OpenStreetMap on ${new Date().toISOString().slice(0, 10)} (source object last edited ${element.timestamp.slice(0, 10)}).`
      }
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

  for (const record of records) delete record._osmProps
}

function inferCategory(osmKey, osmValue, selected) {
  for (const cat of selected) {
    const candidate = TAGS[cat]
    if (candidate && candidate.tag === `${osmKey}:${osmValue}`) return cat
  }
  return 'custom'
}
