// Categories, plans and feature gating shared by the renderer.

/** Credits given to a new account: enough for two live leads. */
export const SIGNUP_CREDITS = 10
/** Credits charged for one live lead record. */
export const CREDITS_PER_LEAD = 5

export const CATEGORIES = [
  { key: 'restaurants', label: 'Restaurants' },
  { key: 'hotels', label: 'Hotels' },
  { key: 'dentists', label: 'Dentists' },
  { key: 'clinics', label: 'Clinics' },
  { key: 'real_estate', label: 'Real estate agencies' },
  { key: 'car_dealerships', label: 'Car dealerships' },
  { key: 'construction', label: 'Construction companies' },
  { key: 'beauty_salons', label: 'Beauty salons' },
  { key: 'gyms', label: 'Gyms' },
  { key: 'retail', label: 'Retail stores' },
  { key: 'marketing', label: 'Marketing agencies' },
]

export const PLAN_LIST = [
  {
    id: 'starter',
    name: 'Starter',
    price: 19,
    credits: 100,
    leads: 20,
    tagline: 'For testing a market',
    features: ['20 leads / month (100 credits)', 'Basic filters', 'CSV export', 'Private searches & saved leads'],
    limits: { advancedFilters: false, xlsx: false, lists: false, crm: false, maxResults: 100 },
  },
  {
    id: 'growth',
    name: 'Growth',
    price: 39,
    credits: 300,
    leads: 60,
    tagline: 'For active outbound teams',
    features: ['60 leads / month (300 credits)', 'Advanced filters', 'CSV + Excel (XLSX) exports', 'Saved lead lists', 'Search history'],
    limits: { advancedFilters: true, xlsx: true, lists: true, crm: false, maxResults: 300 },
  },
  {
    id: 'pro',
    name: 'Pro',
    price: 79,
    credits: 1000,
    leads: 200,
    tagline: 'Full prospecting workspace',
    features: ['200 leads / month (1,000 credits)', 'All filters', 'Lead management (statuses & notes)', 'Advanced exports', 'Priority support'],
    limits: { advancedFilters: true, xlsx: true, lists: true, crm: true, maxResults: 500 },
  },
]

export const PLANS = Object.fromEntries(PLAN_LIST.map((p) => [p.id, p]))

export const categoryLabel = (key) => CATEGORIES.find((c) => c.key === key)?.label || key || 'Custom'

export const limitsOf = (planId) => (PLANS[planId] || PLANS.starter).limits

export const can = (planId, feature) => {
  const limits = limitsOf(planId)
  if (feature === 'advancedFilters') return limits.advancedFilters
  if (feature === 'xlsx') return limits.xlsx
  if (feature === 'lists') return limits.lists
  if (feature === 'crm') return limits.crm
  return true
}

// No payment provider is wired into the packaged desktop app, so checkout is
// always explicitly reported as pending configuration — never simulated.
export const PAYMENT_STATUS = {
  configured: false,
  provider: 'stripe',
  missing: ['STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET', 'APP_ORIGIN'],
  note: 'Billing is pending configuration. No payment is simulated: plan changes stay disabled until a payment provider is connected.',
}
