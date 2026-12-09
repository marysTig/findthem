// Runs the Google Maps browser engine in Node (Playwright does not start under Bun).
// Usage: node maps-worker.mjs <search|details> '<json payload>'

import { closeBrowser, placeDetails, search } from './googleMaps.js'

const [kind, raw] = process.argv.slice(2)
const payload = JSON.parse(raw || '{}')

try {
  const result = kind === 'details' ? await placeDetails(payload) : await search(payload)
  process.stdout.write(JSON.stringify({ ok: true, result }))
} catch (error) {
  process.stdout.write(JSON.stringify({ ok: false, error: error?.message || String(error) }))
} finally {
  await closeBrowser()
}

process.exit(0)
