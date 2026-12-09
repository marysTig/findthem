// Live business discovery executed in the renderer (no server needed).
//
// Engine 1 — Google Places API (Text Search New), used when a Google Places
// API key is set. Engine 2 — Google Maps in a headless browser, used when no
// key is set; the Electron main process runs it and returns the records.
// Only fields Google publishes are stored; nothing is invented.

import { categoryLabel } from './catalog.js'

const PLACES_URL = 'https://places.googleapis.com/v1/places:searchText'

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
]

const FIELD_MASK = FIELDS.map((f) => `places.${f}`).join(',')

const bridge = typeof window !== 'undefined' ? window.findthem : undefined

let keyPromise = null

/** The Google Places key comes from the desktop shell, or from the build env. */
export function googlePlacesKey() {
  if (!keyPromise) {
    keyPromise = (async () => {
      const fromEnv = import.meta.env.VITE_GOOGLE_PLACES_API_KEY || ''
      if (fromEnv) return fromEnv
      try {
        const config = await bridge?.getConfig?.()
        return config?.googlePlacesKey || ''
      } catch {
        return ''
      }
    })()
  }
  return keyPromise
}

export async function placesConfigured() {
  return Boolean(await googlePlacesKey())
}

/** Saves the user's own Google Places key on this computer, encrypted by the OS. */
export async function saveGooglePlacesKey(value) {
  if (!bridge?.setPlacesKey) throw new Error('Saving a Google Places key needs the desktop app')
  const result = await bridge.setPlacesKey(value)
  keyPromise = null
  return result
}

export async function clearGooglePlacesKey() {
  return saveGooglePlacesKey('')
}

/** Reads the saved key again (used to show its state on the profile page). */
export async function readGooglePlacesKey() {
  keyPromise = null
  return googlePlacesKey()
}

export function mapsConfigured() {
  return Boolean(bridge?.scrapeMaps)
}

function component(place, type) {
  const hit = (place.addressComponents || []).find((c) => (c.types || []).includes(type))
  return hit?.longText || hit?.shortText || null
}

function toRecord(place, ctx) {
  const cat = ctx.categoryKey || ctx.categories[0] || 'custom'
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
    verification_note: `Read from Google Places on ${new Date().toISOString().slice(0, 10)}.`,
    last_verified_at: new Date().toISOString(),
    raw: place,
  }
}

export async function searchGooglePlaces({
  country,
  region,
  cities = [],
  categories = [],
  keyword,
  customCategory,
  limit = 25,
}) {
  const token = await googlePlacesKey()
  if (!token) throw new Error('No Google Places API key is set')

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
        const res = await fetch(PLACES_URL, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Goog-Api-Key': token,
            'X-Goog-FieldMask': FIELD_MASK,
          },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(20000),
        })
        const text = await res.text()
        if (!res.ok) {
          let detail = text
          try {
            detail = JSON.parse(text)?.error?.message || text
          } catch {
            /* keep raw text */
          }
          throw new Error(`HTTP ${res.status}: ${String(detail).slice(0, 160)}`)
        }
        const data = JSON.parse(text)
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
      ? `Live data from the Google Places API. ${records.length} business record(s) found for “${place}”.`
      : `The Google Places API returned no business for “${place}”. Try another category, a larger city or a keyword.`,
    attribution: 'Business data from Google Maps Platform (Google Places API).',
  }
}

/** Engine 2: the desktop shell opens Google Maps in a headless browser. */
export async function searchGoogleMaps(params) {
  if (!bridge?.scrapeMaps) {
    throw new Error('The Google Maps browser engine needs the desktop app')
  }
  const place = [params.cities?.[0], params.region, params.country].filter(Boolean).join(', ')
  if (!place) throw new Error('A city is required for a Google Maps search')

  const term =
    params.customCategory || params.keyword || (params.categories?.length ? categoryLabel(params.categories[0]) : 'business')

  const result = await bridge.scrapeMaps({
    term,
    limit: params.limit || 25,
    country: params.country || null,
    region: params.region || null,
    city: params.cities?.[0] || null,
    categories: params.categories || [],
  })
  return {
    provider: 'google_maps',
    mode: 'live',
    records: result.records || [],
    note: result.note || `Live data read from Google Maps in a browser.`,
    attribution: 'Business data read from Google Maps.',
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
    note: 'Demo mode is active: these are sample records, not real businesses. No phone, email, website or address is fabricated. Add a Google Places API key, or run the desktop app, for live data.',
  }
}

/** `auto`: Google Places API, then the Google Maps browser engine, then demo. */
export async function runSearch(params) {
  const problems = []

  if (await placesConfigured()) {
    try {
      const result = await searchGooglePlaces(params)
      if (result.records.length > 0) return result
      problems.push('google_places: no records')
    } catch (err) {
      problems.push(`google_places: ${err.message}`)
    }
  } else {
    problems.push('google_places: no API key')
  }

  if (mapsConfigured()) {
    try {
      const result = await searchGoogleMaps(params)
      if (result.records.length > 0) return result
      problems.push('google_maps: no records')
    } catch (err) {
      problems.push(`google_maps: ${err.message}`)
    }
  } else {
    problems.push('google_maps: needs the desktop app')
  }

  const fallback = await searchDemo(params)
  return {
    ...fallback,
    note: `No live source returned records (${problems.join(' | ')}). Clearly labelled demo records are shown instead. ${fallback.note}`,
  }
}

/** Re-reads one Google record (used by "refresh from source"). */
export async function fetchPlaceDetails({ source, sourceId, sourceUrl }) {
  if (!bridge?.placeDetails) throw new Error('Refreshing a lead needs the desktop app')
  return bridge.placeDetails({ source, sourceId, sourceUrl })
}
