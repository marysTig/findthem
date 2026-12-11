// Payment method by country.
//
// Algeria  → bank transfer to a RIB account (money is sent by the customer).
// Otherwise → card / PayPal through Paddle.
//
// The RIB account and the Paddle price IDs are not hard-coded: they come from
// VITE_* variables so the values can be set without a code change. Nothing is
// simulated: a plan only changes when the money really arrives.

const env = import.meta.env || {}

export const BANK_TRANSFER = 'bank_transfer'
export const PADDLE = 'paddle'

const ALGERIA_NAMES = ['algeria', 'algérie', 'algerie', 'dz', 'dza', 'الجزائر']

/** True when the account country is Algeria. */
export function isAlgeria(country) {
  const value = String(country || '').trim().toLowerCase()
  return ALGERIA_NAMES.includes(value)
}

/** 'bank_transfer' for Algeria, 'paddle' for every other country. */
export function paymentMethodFor(country) {
  return isAlgeria(country) ? BANK_TRANSFER : PADDLE
}

export const bankTransfer = {
  accountName: env.VITE_BANK_ACCOUNT_NAME || '',
  bankName: env.VITE_BANK_NAME || '',
  rib: env.VITE_BANK_RIB || '',
  swift: env.VITE_BANK_SWIFT || '',
  currency: env.VITE_BANK_CURRENCY || 'DZD',
  contactEmail: env.VITE_PAYMENT_CONTACT_EMAIL || 'support@findthem.app',
  whatsapp: env.VITE_BANK_WHATSAPP || '',
}

/** True when a WhatsApp number is set, so proof can be sent there. */
export const whatsappReady = Boolean(bankTransfer.whatsapp)

/** Builds a wa.me link with a short pre-filled message. Returns '' if no number. */
export function whatsappProofLink(reference) {
  const digits = String(bankTransfer.whatsapp || '').replace(/\D/g, '')
  if (!digits) return ''
  const text = encodeURIComponent(
    `Hello, I am sending the payment proof for AGENT FOX. Reference: ${reference || ''}. Please activate my plan.`,
  )
  return `https://wa.me/${digits}?text=${text}`
}

/** True when the RIB is filled in, so the details can be shown. */
export const bankTransferReady = Boolean(bankTransfer.accountName && bankTransfer.rib)

export const paddle = {
  clientToken: env.VITE_PADDLE_CLIENT_TOKEN || '',
  environment: env.VITE_PADDLE_ENV === 'sandbox' ? 'sandbox' : 'production',
  prices: {
    starter: env.VITE_PADDLE_PRICE_STARTER || '',
    growth: env.VITE_PADDLE_PRICE_GROWTH || '',
    pro: env.VITE_PADDLE_PRICE_PRO || '',
  },
}

export const paddleReady = Boolean(paddle.clientToken && Object.values(paddle.prices).some(Boolean))

export const paddlePriceFor = (planId) => paddle.prices[planId] || ''

const SCRIPT_URL = 'https://cdn.paddle.com/paddle/v2/paddle.js'
let loading = null

/** Loads Paddle.js once, then initializes it with the client-side token. */
export function loadPaddle() {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Card payment is only available in the browser.'))
  }
  if (loading) return loading
  loading = new Promise((resolve, reject) => {
    const start = () => {
      try {
        if (paddle.environment === 'sandbox') window.Paddle.Environment.set('sandbox')
        window.Paddle.Initialize({ token: paddle.clientToken })
        resolve(window.Paddle)
      } catch (err) {
        loading = null
        reject(err)
      }
    }
    if (window.Paddle) {
      start()
      return
    }
    const script = document.createElement('script')
    script.src = SCRIPT_URL
    script.async = true
    script.onload = start
    script.onerror = () => {
      loading = null
      reject(new Error('The payment page could not load. Check your connection and try again.'))
    }
    document.head.appendChild(script)
  })
  return loading
}

/** Opens the Paddle overlay checkout for one plan. */
export async function openPaddleCheckout({ planId, planName, email, userId, onCompleted }) {
  if (!paddleReady) {
    throw new Error('Card payment is not open yet. Please contact support.')
  }
  const priceId = paddlePriceFor(planId)
  if (!priceId) {
    throw new Error(`The ${planName || planId} price is not set up yet. Please contact support.`)
  }
  const instance = await loadPaddle()
  const options = {
    items: [{ priceId, quantity: 1 }],
    customData: { userId: String(userId || ''), planId: String(planId) },
    settings: { displayMode: 'overlay', theme: 'light' },
    eventCallback: (event) => {
      if (event?.name === 'checkout.completed') onCompleted?.(event.data || null)
    },
  }
  if (email) options.customer = { email }
  instance.Checkout.open(options)
}
