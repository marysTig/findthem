// Card payment through SlickPay (CIB / Edahabia cards, Algeria).
//
// The browser never sees the SlickPay key. It asks the site server to create
// the invoice, then redirects the user to the SlickPay payment page. When the
// user comes back, the server checks the payment with SlickPay and applies
// the plan. No payment is simulated: a plan changes only after SlickPay
// confirms that the invoice is paid.

import { supabase } from '../supabase.js'

export const SLICKPAY = 'slickpay'

/** Plan prices in DZD (same values as the server). */
export const slickpayPlans = {
  starter: 5000,
  growth: 10000,
  pro: 20000,
}

async function accessToken() {
  const { data } = await supabase.auth.getSession()
  let token = data?.session?.access_token || ''
  if (!token) {
    const refreshed = await supabase.auth.refreshSession()
    token = refreshed.data?.session?.access_token || ''
  }
  if (!token) throw new Error('Reconnectez-vous pour payer.')
  return token
}

async function postJson(path, body) {
  const res = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error || data.message || 'La demande de paiement a échoué. Réessayez.')
  return data
}

/** Creates a SlickPay invoice and sends the browser to its payment page. */
export async function startSlickPayCheckout({ planId }) {
  const token = await accessToken()
  const data = await postJson('/api/slickpay/checkout', { plan: planId, accessToken: token })
  if (!data?.url) throw new Error('La page de paiement n’a pas pu s’ouvrir. Réessayez.')
  window.location.href = data.url
}

/** Asks the server to check a returned invoice and apply the plan if paid. */
export async function verifySlickPayPayment({ invoiceId }) {
  const token = await accessToken()
  return postJson('/api/slickpay/verify', { invoiceId: String(invoiceId), accessToken: token })
}
