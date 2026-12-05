// Lead quality scoring — only measurable, present facts are rewarded.
// Nothing is inferred: a missing field scores 0, it is never guessed.

const FRESH_DAYS = 180

export function scoreLead(record, ctx = {}) {
  const breakdown = []
  let score = 0

  const add = (label, points, max, detail) => {
    breakdown.push({ label, points, max, detail })
    score += points
  }

  // 1. Category match --------------------------------------------------------
  const wantedCats = ctx.categories || []
  const catMatch =
    wantedCats.length === 0 ||
    wantedCats.includes(record.category_key) ||
    (ctx.keyword && String(record.name || '').toLowerCase().includes(String(ctx.keyword).toLowerCase()))
  add(
    'Business matches the selected category',
    catMatch ? 25 : 0,
    25,
    catMatch
      ? `Listed as “${record.category_label || record.category_key}” in the selected category set.`
      : 'Category of the record does not match the requested categories.',
  )

  // 2. Location match --------------------------------------------------------
  const cityOk = !ctx.city || normalize(record.city) === normalize(ctx.city)
  const regionOk = !ctx.region || !record.region || normalize(record.region) === normalize(ctx.region)
  const countryOk = !ctx.country || normalize(record.country) === normalize(ctx.country)
  const locMatch = cityOk && regionOk && countryOk
  add(
    'Business matches the selected location',
    locMatch ? 25 : 0,
    25,
    locMatch
      ? `Address resolves to ${[record.city, record.region, record.country].filter(Boolean).join(', ')}.`
      : 'Location does not fully match the requested city / region / country.',
  )

  // 3. Website ---------------------------------------------------------------
  const hasWebsite = !!record.website
  add(
    'Website available',
    hasWebsite ? 10 : 0,
    10,
    hasWebsite ? `Website on file: ${record.website}` : 'No website published for this business.',
  )
  const reachable = record.verification_status === 'website_reachable'
  add(
    'Website accessible (checked)',
    reachable ? 10 : 0,
    10,
    reachable
      ? 'Website responded successfully on the last verification check.'
      : 'Website accessibility has not been confirmed by a check.',
  )

  // 4. Contact data ----------------------------------------------------------
  add('Public business phone', record.phone ? 10 : 0, 10, record.phone ? 'Phone number published at the source.' : 'No phone published at the source.')
  add('Public business email', record.email ? 10 : 0, 10, record.email ? 'Email published at the source.' : 'No email published at the source.')

  // 5. Freshness -------------------------------------------------------------
  const days = record.last_verified_at ? daysSince(record.last_verified_at) : null
  const fresh = days !== null && days <= FRESH_DAYS
  add(
    'Information recently verified',
    fresh ? 10 : 0,
    10,
    fresh
      ? `Last verified ${days} day(s) ago (threshold ${FRESH_DAYS} days).`
      : 'No verification in the last 180 days.',
  )

  return { score: Math.max(0, Math.min(100, score)), breakdown }
}

export function scoreBand(score) {
  if (score >= 80) return 'high'
  if (score >= 60) return 'good'
  if (score >= 40) return 'fair'
  return 'low'
}

export function daysSince(iso) {
  const then = new Date(iso).getTime()
  if (Number.isNaN(then)) return null
  return Math.max(0, Math.floor((Date.now() - then) / 86400000))
}

function normalize(v) {
  return String(v || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
}
