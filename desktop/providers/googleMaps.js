// Google Maps engine — headless browser scraping (Playwright).
//
// Used when GOOGLE_PLACES_API_KEY is not set. Playwright opens a Chromium
// browser, loads Google Maps, scrolls the result list and reads the cards that
// Google displays. Only visible text is stored; nothing is invented.
//
// The browser is the one already installed on the machine (Microsoft Edge or
// Google Chrome). No extra browser download is needed.

import { createRequire } from 'node:module'
import { categoryLabel } from '../../shared/categories.js'

export const key = 'google_maps'
export const label = 'Google Maps (browser)'
export const license = 'Google Maps page content — scraping is not covered by the Google Maps Platform terms'
export const allowsCommercialExport = false

const CHANNELS = (process.env.GOOGLE_MAPS_CHANNELS || 'msedge,chrome').split(',').map((c) => c.trim()).filter(Boolean)
const HEADLESS = process.env.GOOGLE_MAPS_HEADLESS !== '0'
const MAX_SCROLLS = Number(process.env.GOOGLE_MAPS_MAX_SCROLLS || 12)
const DETAIL_MAX = Number(process.env.GOOGLE_MAPS_DETAIL_MAX || 8)
const DETAIL_BUDGET_MS = Number(process.env.GOOGLE_MAPS_DETAIL_BUDGET_MS || 45000)

const today = () => new Date().toISOString().slice(0, 10)

// Playwright does not start under Bun, so the Bun server runs the scraper in a
// small Node child process. Electron and Node call the code below directly.
const isBun = typeof Bun !== 'undefined'

async function delegate(kind, payload) {
  const { spawn } = await import('node:child_process')
  const { fileURLToPath } = await import('node:url')
  const worker = fileURLToPath(new URL('./maps-worker.mjs', import.meta.url))
  const node = process.env.NODE_BINARY || 'node'

  return new Promise((resolve, reject) => {
    const child = spawn(node, [worker, kind, JSON.stringify(payload)], { stdio: ['ignore', 'pipe', 'pipe'] })
    let out = ''
    let err = ''
    const timer = setTimeout(() => {
      child.kill()
      reject(new Error('Google Maps engine timed out'))
    }, Number(process.env.GOOGLE_MAPS_TOTAL_TIMEOUT_MS || 180000))

    child.stdout.on('data', (chunk) => {
      out += chunk
    })
    child.stderr.on('data', (chunk) => {
      err += chunk
    })
    child.on('error', (error) => {
      clearTimeout(timer)
      reject(error)
    })
    child.on('close', () => {
      clearTimeout(timer)
      try {
        const parsed = JSON.parse(out)
        if (parsed.ok) resolve(parsed.result)
        else reject(new Error(parsed.error || 'Google Maps engine failed'))
      } catch {
        reject(new Error(err.trim().slice(0, 200) || 'Google Maps engine returned no data'))
      }
    })
  })
}

let browserPromise = null

async function launch() {
  let chromium
  try {
    ;({ chromium } = await import('playwright-core'))
  } catch {
    throw new Error('playwright-core is not installed')
  }
  const errors = []
  for (const channel of CHANNELS) {
    try {
      return await chromium.launch({ channel, headless: HEADLESS })
    } catch (err) {
      errors.push(`${channel}: ${err.message.split('\n')[0]}`)
    }
  }
  try {
    return await chromium.launch({ headless: HEADLESS })
  } catch (err) {
    errors.push(`bundled chromium: ${err.message.split('\n')[0]}`)
  }
  throw new Error(`No browser could be started (${errors.join(' | ')})`)
}

async function browser() {
  if (!browserPromise) {
    browserPromise = launch().catch((err) => {
      browserPromise = null
      throw err
    })
  }
  return browserPromise
}

const require = createRequire(import.meta.url)

export function isConfigured() {
  try {
    require.resolve('playwright-core')
    return true
  } catch {
    return false
  }
}

export async function closeBrowser() {
  if (!browserPromise) return
  try {
    const instance = await browserPromise
    await instance.close()
  } catch {
    /* already closed */
  }
  browserPromise = null
}

async function acceptConsent(page) {
  const labels = ['Accept all', 'Tout accepter', 'Alle akzeptieren', 'Aceptar todo', 'Accetta tutto']
  for (const label of labels) {
    const button = page.locator(`button:has-text("${label}")`).first()
    if (await button.count()) {
      await button.click({ timeout: 3000 }).catch(() => {})
      await page.waitForTimeout(1200)
      return
    }
  }
}

function parseCard(text) {
  const lines = String(text || '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
  const ratingLine = lines.find((l) => /^\d[.,]\d\s*\(/.test(l))
  const rating = ratingLine ? Number(ratingLine.replace(',', '.').split('(')[0]) : null
  const reviews = ratingLine ? Number(ratingLine.replace(/[^\d]/g, '').slice(1)) || null : null

  const phoneLine = lines.find((l) => /^\+?[\d\s().-]{8,}$/.test(l) && (l.match(/\d/g) || []).length >= 7)
  const addressLine = lines.find(
    (l) => /\d/.test(l) && !/^\d[.,]\d/.test(l) && !/^\+?[\d\s().-]+$/.test(l) && !/^(Open|Closed|Ouvert|Fermé|Opens|Closes)/i.test(l),
  )
  const categoryLine = lines.find(
    (l) => l !== lines[0] && l !== ratingLine && l !== addressLine && l !== phoneLine && !/^(Open|Closed|Ouvert|Fermé|Opens|Closes|·)/i.test(l) && l.length < 60,
  )

  return {
    name: lines[0] || null,
    rating: Number.isFinite(rating) ? rating : null,
    reviews,
    category: categoryLine || null,
    address: addressLine || null,
    phone: phoneLine || null,
  }
}

function placeIdFromHref(href) {
  const match = String(href || '').match(/!1s(0x[0-9a-f]+:0x[0-9a-f]+)/i)
  if (match) return match[1]
  const data = String(href || '').match(/data=!4m\d+!3m3!1s([^!]+)/)
  if (data) return data[1]
  return null
}

async function readPlacePage(page, url) {
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 })
  await page.waitForTimeout(2500)
  return page.evaluate(() => {
    const text = (selector) => document.querySelector(selector)?.textContent?.trim() || null
    const attr = (selector, name) => document.querySelector(selector)?.getAttribute(name) || null
    const address = attr('button[data-item-id="address"]', 'aria-label')
    const phone = attr('button[data-item-id^="phone:tel:"]', 'aria-label')
    const website = document.querySelector('a[data-item-id="authority"]')?.href || null
    return {
      name: text('h1'),
      address: address ? address.replace(/^Address:\s*/i, '') : null,
      phone: phone ? phone.replace(/^Phone:\s*/i, '') : null,
      website,
      category: text('button[jsaction*="category"]') || text('div.DkEaL'),
      rating: text('div.F7nice span[aria-hidden="true"]'),
    }
  })
}

async function scrapeList(page, query, limit) {
  const url = `https://www.google.com/maps/search/${encodeURIComponent(query)}?hl=en`
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 })
  await acceptConsent(page)

  const feed = page.locator('div[role="feed"]').first()
  await feed.waitFor({ timeout: 25000 }).catch(() => {})

  let previous = 0
  let stable = 0
  for (let i = 0; i < MAX_SCROLLS; i++) {
    const count = await page.locator('div[role="feed"] a[href*="/maps/place/"]').count()
    if (count >= limit) break
    if (count === previous) stable += 1
    else stable = 0
    previous = count
    if (stable >= 2) break
    await feed.evaluate((el) => el.scrollBy(0, el.scrollHeight)).catch(() => {})
    await page.waitForTimeout(1500)
  }

  return page.evaluate(() => {
    const anchors = Array.from(document.querySelectorAll('div[role="feed"] a[href*="/maps/place/"]'))
    const seen = new Set()
    const rows = []
    for (const anchor of anchors) {
      const href = anchor.href
      if (!href || seen.has(href)) continue
      seen.add(href)
      const card = anchor.closest('div.Nv2PK') || anchor.parentElement?.parentElement
      rows.push({ href, text: card?.innerText || anchor.getAttribute('aria-label') || '' })
    }
    return rows
  })
}

export async function search({
  country,
  region,
  cities = [],
  categories = [],
  keyword,
  customCategory,
  limit = 25,
}) {
  const place = [cities[0], region, country].filter(Boolean).join(', ')
  if (!place) throw new Error('A city is required for a Google Maps search')

  if (isBun) return delegate('search', { country, region, cities, categories, keyword, customCategory, limit })

  const term = customCategory || keyword || (categories.length ? categoryLabel(categories[0]) : 'business')
  const query = `${term} in ${place}`

  const instance = await browser()
  const context = await instance.newContext({ locale: 'en-US', viewport: { width: 1400, height: 900 } })
  const page = await context.newPage()

  try {
    const cards = await scrapeList(page, query, limit)
    const records = []
    const seen = new Set()

    for (const card of cards) {
      const parsed = parseCard(card.text)
      if (!parsed.name) continue
      const sourceId = placeIdFromHref(card.href) || `${parsed.name}|${parsed.address || ''}`.toLowerCase()
      if (seen.has(sourceId)) continue
      seen.add(sourceId)
      records.push({
        source: 'google_maps',
        source_id: sourceId,
        name: parsed.name,
        category_key: categories[0] || 'custom',
        category_label: parsed.category || (categories[0] ? categoryLabel(categories[0]) : 'Business'),
        country: country || null,
        region: region || null,
        city: cities[0] || null,
        address: parsed.address || null,
        phone: parsed.phone || null,
        email: null,
        website: null,
        latitude: null,
        longitude: null,
        source_url: card.href,
        verification_status: 'source_verified',
        verification_note: `Read from the Google Maps result list on ${today()}.`,
        last_verified_at: new Date().toISOString(),
        raw: { rating: parsed.rating, reviews: parsed.reviews },
      })
      if (records.length >= limit) break
    }

    // Open the first results to read the phone and the website Google shows.
    const budget = Date.now() + DETAIL_BUDGET_MS
    const detailPage = await context.newPage()
    for (let i = 0; i < Math.min(DETAIL_MAX, records.length); i++) {
      if (Date.now() > budget) break
      const record = records[i]
      try {
        const detail = await readPlacePage(detailPage, record.source_url)
        if (detail.phone) record.phone = detail.phone
        if (detail.website) record.website = detail.website
        if (detail.address) record.address = detail.address
        if (detail.category) record.category_label = detail.category
        if (detail.rating) record.raw.rating = Number(String(detail.rating).replace(',', '.')) || record.raw.rating
        record.verification_note = `Read from Google Maps on ${today()}.`
      } catch {
        /* keep the list data */
      }
    }
    await detailPage.close().catch(() => {})

    return {
      provider: 'google_maps',
      mode: 'live',
      records,
      note: records.length
        ? `Live data read from Google Maps in a browser. ${records.length} business record(s) found for “${query}”. Phone and website are read from the place page when Google shows them.`
        : `Google Maps showed no business for “${query}”. Try another category, a larger city or a keyword.`,
      attribution: 'Business data read from Google Maps.',
    }
  } finally {
    await context.close().catch(() => {})
  }
}

/** Reads one place page again (used by the "refresh from source" action). */
export async function placeDetails({ url }) {
  if (!url) throw new Error('This lead has no Google Maps link')
  if (isBun) return delegate('details', { url })
  const instance = await browser()
  const context = await instance.newContext({ locale: 'en-US' })
  const page = await context.newPage()
  try {
    const detail = await readPlacePage(page, url)
    return {
      name: detail.name,
      phone: detail.phone,
      website: detail.website,
      address: detail.address,
      city: null,
      category: detail.category,
      status: null,
      sourceUrl: url,
      raw: detail,
    }
  } finally {
    await context.close().catch(() => {})
  }
}
