// Reads a single OSM object from the OpenStreetMap API to recover the contact
// fields the search endpoint does not return. Only tags that really exist in the
// source are mapped — nothing is generated.

const API = (process.env.OSM_API_URL || 'https://api.openstreetmap.org/api/0.6').replace(/\/$/, '')
const UA = process.env.PROVIDER_USER_AGENT || 'FindThemBot/1.0'
const TIMEOUT_MS = Number(process.env.OSM_API_TIMEOUT_MS || 8000)

let lastCall = 0

function throttle(gap = Number(process.env.OSM_API_MIN_GAP_MS || 120)) {
  const wait = Math.max(0, lastCall + gap - Date.now())
  lastCall = Date.now() + wait
  return wait > 0 ? new Promise((resolve) => setTimeout(resolve, wait)) : Promise.resolve()
}

/** Returns `{ tags, timestamp, lat, lon }` for `node/123`, `way/123`, `relation/123`. */
export async function fetchOsmElement(sourceId) {
  const [type, id] = String(sourceId || '').split('/')
  if (!type || !id || !['node', 'way', 'relation'].includes(type)) return null
  await throttle()
  const res = await fetch(`${API}/${type}/${id}.json`, {
    headers: { 'User-Agent': UA, Accept: 'application/json' },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  })
  if (!res.ok) return null
  const body = await res.json().catch(() => null)
  const element = body?.elements?.[0]
  if (!element) return null
  return {
    tags: element.tags || {},
    timestamp: element.timestamp || null,
    lat: element.lat ?? element.center?.lat ?? null,
    lon: element.lon ?? element.center?.lon ?? null,
  }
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
  const address =
    pick(tags, ['addr:full']) ||
    (street ? [street, postcode].filter(Boolean).join(', ') : null)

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
