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

  const wantedCats = ctx.categories || []
  const catMatch =
    wantedCats.length === 0 ||
    wantedCats.includes(record.category_key) ||
    (ctx.keyword && String(record.name || '').toLowerCase().includes(String(ctx.keyword).toLowerCase()))
  add(
    'L’entreprise correspond à la catégorie choisie',
    catMatch ? 25 : 0,
    25,
    catMatch
      ? `Classée « ${record.category_label || record.category_key} » dans la catégorie sélectionnée.`
      : 'La catégorie de la fiche ne correspond pas aux catégories demandées.',
  )

  const cityOk = !ctx.city || normalize(record.city) === normalize(ctx.city)
  const regionOk = !ctx.region || !record.region || normalize(record.region) === normalize(ctx.region)
  const countryOk = !ctx.country || normalize(record.country) === normalize(ctx.country)
  const locMatch = cityOk && regionOk && countryOk
  add(
    'L’entreprise correspond au lieu choisi',
    locMatch ? 25 : 0,
    25,
    locMatch
      ? `L’adresse correspond à ${[record.city, record.region, record.country].filter(Boolean).join(', ')}.`
      : 'Le lieu ne correspond pas complètement à la ville / région / pays demandé.',
  )

  const hasWebsite = !!record.website
  add('Site web disponible', hasWebsite ? 10 : 0, 10, hasWebsite ? `Site web enregistré : ${record.website}` : 'Aucun site web publié pour cette entreprise.')

  const reachable = record.verification_status === 'website_reachable'
  add(
    'Site web accessible (vérifié)',
    reachable ? 10 : 0,
    10,
    reachable
      ? 'Le site web a répondu correctement au dernier contrôle.'
      : 'L’accessibilité du site n’a pas été confirmée par un contrôle.',
  )

  add('Téléphone public de l’entreprise', record.phone ? 10 : 0, 10, record.phone ? 'Numéro de téléphone publié à la source.' : 'Aucun téléphone publié à la source.')
  add('Email public de l’entreprise', record.email ? 10 : 0, 10, record.email ? 'Email publié à la source.' : 'Aucun email publié à la source.')

  const days = record.last_verified_at ? daysSince(record.last_verified_at) : null
  const fresh = days !== null && days <= FRESH_DAYS
  add(
    'Informations vérifiées récemment',
    fresh ? 10 : 0,
    10,
    fresh
      ? `Dernière vérification il y a ${days} jour(s) (seuil ${FRESH_DAYS} jours).`
      : 'Aucune vérification dans les 180 derniers jours.',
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
