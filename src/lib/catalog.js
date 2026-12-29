// Categories, plans and feature gating shared by the renderer.

import { ALL_SUBCATEGORIES, categoryLabel as labelOfCategory } from '../../shared/categories.js'

/** Plan given to a new account: free base plan, no card, no expiry. */
export const SIGNUP_PLAN = 'basic'
/** Credits given to a new account: enough for two live leads. */
export const SIGNUP_CREDITS = 10
/** Credits charged for one live lead record. */
export const CREDITS_PER_LEAD = 5

export const CATEGORIES = ALL_SUBCATEGORIES.map((sub) => ({ key: sub.key, label: sub.name }))

export const PLAN_LIST = [
  {
    id: 'basic',
    name: 'Base',
    price: 0,
    credits: 10,
    leads: 2,
    tagline: 'Plan de base gratuit pour les nouveaux comptes',
    features: ['10 crédits à l’inscription (2 prospects)', 'Filtres de base', 'Export CSV', 'Recherches privées et prospects enregistrés'],
    limits: { advancedFilters: false, xlsx: false, lists: false, crm: false, maxResults: 100 },
  },
  {
    id: 'starter',
    name: 'Starter',
    price: 5000,
    credits: 100,
    leads: 20,
    tagline: 'Pour tester un marché',
    features: ['20 prospects / mois (100 crédits)', 'Filtres de base', 'Export CSV', 'Recherches privées et prospects enregistrés'],
    limits: { advancedFilters: false, xlsx: false, lists: false, crm: false, maxResults: 100 },
  },
  {
    id: 'growth',
    name: 'Growth',
    price: 10000,
    credits: 300,
    leads: 60,
    tagline: 'Pour les équipes de prospection actives',
    features: ['60 prospects / mois (300 crédits)', 'Filtres avancés', 'Exports CSV + Excel (XLSX)', 'Listes de prospects enregistrées', 'Historique des recherches'],
    limits: { advancedFilters: true, xlsx: true, lists: true, crm: false, maxResults: 300 },
  },
  {
    id: 'pro',
    name: 'Pro',
    price: 20000,
    credits: 1000,
    leads: 200,
    tagline: 'Espace de prospection complet',
    features: ['200 prospects / mois (1 000 crédits)', 'Tous les filtres', 'Gestion des prospects (statuts et notes)', 'Exports avancés', 'Support prioritaire'],
    limits: { advancedFilters: true, xlsx: true, lists: true, crm: true, maxResults: 500 },
  },
]

export const PLANS = Object.fromEntries(PLAN_LIST.map((p) => [p.id, p]))

export const categoryLabel = (key) => labelOfCategory(key)

export const limitsOf = (planId) => (PLANS[planId] || PLANS.starter).limits

export const can = (planId, feature) => {
  const limits = limitsOf(planId)
  if (feature === 'advancedFilters') return limits.advancedFilters
  if (feature === 'xlsx') return limits.xlsx
  if (feature === 'lists') return limits.lists
  if (feature === 'crm') return limits.crm
  return true
}

// Payment method: card (CIB / Edahabia) through SlickPay.
// Nothing is simulated: a plan changes only when SlickPay confirms the payment.
export const PAYMENT_STATUS = {
  configured: true,
  providers: ['slickpay'],
  methods: [{ id: 'slickpay', label: 'Carte (CIB / Edahabia)', countries: 'Algérie' }],
  missing: [],
  note: 'Les paiements sont traités par SlickPay (cartes CIB / Edahabia) en dinars algériens (DA).',
}
