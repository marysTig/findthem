// Test bout en bout Affiliate : importe 1 produit + 1 tarif, crée une
// commande avec un compte affilié temporaire, fait passer les statuts avec
// un compte admin temporaire, vérifie les calculs, puis nettoie tout.
// Les comptes et les données de test sont supprimés à la fin.
import { readFileSync, existsSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createClient } from '@supabase/supabase-js'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const env = {}
if (existsSync(resolve(root, '.env'))) {
  for (const line of readFileSync(resolve(root, '.env'), 'utf8').split(/\r?\n/)) {
    const m = line.match(/^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/)
    if (m) env[m[1]] = m[2].trim().replace(/^"|"$/g, '')
  }
}
const url = env.VITE_SUPABASE_URL || env.NEXT_PUBLIC_SUPABASE_URL
const anon = env.VITE_SUPABASE_PUBLISHABLE_KEY || env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
const token = readFileSync(resolve(root, '.supabase-token'), 'utf8').trim()
const ref = (url.match(/https:\/\/([a-z0-9]+)\.supabase\.co/i) || [])[1]
if (!url || !anon || !ref) throw new Error('Config Supabase manquante dans .env')

async function sql(query) {
  const res = await fetch(`https://api.supabase.com/v1/projects/${ref}/database/query`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query }),
  })
  const text = await res.text()
  if (!res.ok) throw new Error(`SQL HTTP ${res.status}: ${text.slice(0, 800)}`)
  return JSON.parse(text)
}

const stamp = Date.now()
const ADMIN_EMAIL = `aff-e2e-admin-${stamp}@example.com`
const AFF_EMAIL = `aff-e2e-user-${stamp}@example.com`
const PASSWORD = `E2e!${stamp}-Abc123`
const TEST_SAWA = 990000000 + (stamp % 9000000)
const IDEM = `e2e-${stamp}-key1`

const admin = createClient(url, anon)
const aff = createClient(url, anon, { auth: { persistSession: false } })

let passes = 0
let fails = 0
const check = (label, ok, extra = '') => {
  console.log(`${ok ? '✓' : '✗'} ${label}${extra ? ` — ${extra}` : ''}`)
  if (ok) passes += 1; else fails += 1
}
const rpc = async (client, fn, args) => {
  const { data, error } = await client.rpc(fn, args)
  if (error) throw new Error(`${fn}: ${error.message}`)
  return data
}

let adminId = null
let affId = null
let productId = null
let communeId = null
let orderId = null
let orderNumber = ''

try {
  // ── comptes ──────────────────────────────────────────────────────────────
  const a = await sql(
    `select id from auth.users where email in ('${ADMIN_EMAIL}','${AFF_EMAIL}')`,
  )
  for (const row of a) {
    await sql(`delete from auth.users where id = '${row.id}'`)
  }

  const s1 = await admin.auth.signUp({ email: ADMIN_EMAIL, password: PASSWORD })
  if (!s1.data.user) throw new Error(`signUp admin: ${s1.error?.message}`)
  adminId = s1.data.user.id
  const s2 = await aff.auth.signUp({ email: AFF_EMAIL, password: PASSWORD })
  if (!s2.data.user) throw new Error(`signUp affilié: ${s2.error?.message}`)
  affId = s2.data.user.id
  let as1 = admin.auth.getSession()
  let as2 = aff.auth.getSession()
  if (!s1.data.session) as1 = await admin.auth.signInWithPassword({ email: ADMIN_EMAIL, password: PASSWORD })
  else as1 = { data: { session: s1.data.session } }
  if (!s2.data.session) as2 = await aff.auth.signInWithPassword({ email: AFF_EMAIL, password: PASSWORD })
  else as2 = { data: { session: s2.data.session } }
  if (!as1.data?.session) throw new Error('Session admin introuvable après inscription')
  if (!as2.data?.session) throw new Error('Session affilié introuvable après inscription')
  check('comptes de test créés, sessions ouvertes', true)

  // Le déclencheur de création de profil doit exister ; sinon on le crée.
  await sql(
    `insert into public.profiles (id, email, full_name, plan, plan_status, credits_remaining, created_at)
     values ('${adminId}', '${ADMIN_EMAIL}', 'E2E Admin', 'pro', 'trial', 10, now()),
            ('${affId}', '${AFF_EMAIL}', 'E2E Affilié', 'pro', 'trial', 10, now())
     on conflict (id) do nothing`,
  )
  await sql(`update public.profiles set role = 'admin' where id = '${adminId}'`)
  check('rôle admin temporaire appliqué', true)

  // ── tarif + import (admin) ───────────────────────────────────────────────
  const nRates = await rpc(admin, 'affiliate_set_delivery_rates', {
    p_rows: [{ wilaya_code: 16, price_office: 600, price_home: 900 }],
  })
  check('tarif enregistré (Alger bureau 600 / porte 900)', Number(nRates) === 1, `retour=${nRates}`)

  // Même produit, deux appels : import puis réimport (mise à jour).
  const row = {
    sawa9ly_id: TEST_SAWA,
    name: 'Produit E2E Test',
    description: 'Produit de test bout en bout',
    image: 'https://example.com/e2e.jpg',
    images: ['https://example.com/e2e.jpg', 'https://example.com/e2e-2.jpg'],
    category: 'Test',
    subcategory: 'E2E',
    base_price: 1000,
    is_active: true,
  }
  const imp1 = await rpc(admin, 'affiliate_import_products', { p_rows: [row] })
  check('import produit (création)', imp1?.created === 1, JSON.stringify(imp1))
  const imp2 = await rpc(admin, 'affiliate_import_products', { p_rows: [{ ...row, name: 'Produit E2E Test v2' }] })
  check('réimport = mise à jour, pas de doublon', imp2?.updated === 1, JSON.stringify(imp2))

  const prod = await sql(
    `select id, name, base_price from public.affiliate_products where sawa9ly_id = ${TEST_SAWA}`,
  )
  productId = prod[0]?.id
  check('produit retrouvé en base', Boolean(productId) && Number(prod[0].base_price) === 1000, `id=${productId}`)

  // ── catalogue (affilié) ──────────────────────────────────────────────────
  const cat1 = await aff.from('affiliate_products')
    .select('id, name, base_price').eq('id', productId).maybeSingle()
  check('affilié voit le produit actif', !cat1.error && cat1.data?.id === productId)

  const [c16] = await sql(
    `select id, name from public.communes where wilaya_code = 16 order by id limit 1`,
  )
  communeId = c16.id
  check('commune d’Alger trouvée', Boolean(communeId), c16.name)

  // ── commande (affilié) : 2 × 1200 DA, porte 900 ─────────────────────────
  const orderArgs = {
    p_product_id: productId,
    p_quantity: 2,
    p_sell_price: 1200,
    p_customer_name: 'Client E2E',
    p_customer_phone: '+213 550 12 34 56',
    p_wilaya_code: 16,
    p_commune_id: communeId,
    p_delivery_type: 'home',
    p_address: 'Adresse E2E 1',
    p_note: 'Test E2E',
    p_idempotency: IDEM,
  }
  const o1 = await rpc(aff, 'affiliate_create_order', orderArgs)
  orderId = o1.id
  orderNumber = o1.order_number
  check('commande créée', Boolean(orderId) && o1.status === 'new', orderNumber)
  check('total = 1200×2 + 900 = 3300', Number(o1.total) === 3300, `total=${o1.total}`)
  check('commission = (1200−1000)×2 = 400', Number(o1.commission) === 400, `commission=${o1.commission}`)
  check('téléphone normalisé en 0550123456', o1.customer_phone === '0550123456', o1.customer_phone)

  // Double envoi avec la même clé : doit renvoyer la même commande.
  const o1b = await rpc(aff, 'affiliate_create_order', orderArgs)
  check('anti-doublon : même clé → même commande', o1b.id === orderId, `id=${o1b.id} / ${orderId}`)

  // ── refus attendus ───────────────────────────────────────────────────────
  let lowRejected = false
  try {
    await rpc(aff, 'affiliate_create_order', { ...orderArgs, p_sell_price: 900, p_idempotency: `${IDEM}-low` })
  } catch (e) { lowRejected = /SELL_PRICE_TOO_LOW/.test(e.message) }
  check('prix de vente < prix de base refusé', lowRejected)

  let phoneRejected = false
  try {
    await rpc(aff, 'affiliate_create_order', { ...orderArgs, p_customer_phone: '1234', p_idempotency: `${IDEM}-tel` })
  } catch (e) { phoneRejected = /INVALID_PHONE/.test(e.message) }
  check('téléphone invalide refusé', phoneRejected)

  // ── statuts (admin) ──────────────────────────────────────────────────────
  for (const st of ['confirmed', 'shipped', 'delivered']) {
    const r = await rpc(admin, 'affiliate_set_order_status', { p_order_id: orderId, p_status: st, p_note: `E2E ${st}` })
    check(`admin → ${st}`, r.status === st)
  }
  const delivered = await rpc(admin, 'affiliate_set_order_status', { p_order_id: orderId, p_status: 'delivered' })
  check('commission validée après livraison', delivered.commission_status === 'approved', delivered.commission_status)

  const hist = await sql(
    `select status from public.affiliate_order_events where order_id = ${orderId} order by changed_at, id`,
  )
  const seq = hist.map((h) => h.status).join('>')
  check('historique complet écrit', seq === 'new>confirmed>shipped>delivered', seq)

  // Annulation affilié impossible après livraison.
  let cancelRejected = false
  try {
    await rpc(aff, 'affiliate_cancel_order', { p_order_id: orderId })
  } catch (e) { cancelRejected = /ORDER_NOT_CANCELLABLE/.test(e.message) }
  check('affilié ne peut plus annuler après livraison', cancelRejected)

  // ── lecture (affilié + admin) ────────────────────────────────────────────
  const mine = await aff.from('affiliate_orders').select('id, status').eq('id', orderId).maybeSingle()
  check('affilié relit sa commande', mine.data?.status === 'delivered')
  const all = await admin.from('affiliate_orders').select('id').eq('id', orderId).maybeSingle()
  check('admin lit la commande', all.data?.id === orderId)

  const summary = await rpc(admin, 'affiliate_sales_summary')
  const mine2 = (summary || []).find((s) => s.affiliate_id === affId)
  check('récapitulatif admin contient l’affilié test', Boolean(mine2) && Number(mine2.approved_amount) === 400, JSON.stringify(mine2))

  // ── annulation affilié sur une commande « nouvelle » ─────────────────────
  const o2 = await rpc(aff, 'affiliate_create_order', {
    ...orderArgs, p_idempotency: `${IDEM}-cancel`, p_quantity: 1,
  })
  const cancelled = await rpc(aff, 'affiliate_cancel_order', { p_order_id: o2.id })
  check(
    'affilié annule sa commande « nouvelle »',
    cancelled.status === 'cancelled' && cancelled.commission_status === 'cancelled',
    `${cancelled.status} / ${cancelled.commission_status}`,
  )
} catch (e) {
  console.error('ERREUR FATALE:', e.message)
  fails += 1
} finally {
  // ── nettoyage ─────────────────────────────────────────────────────────────
  console.log('\nNettoyage des données de test…')
  try {
    if (orderId) await sql(`delete from public.affiliate_order_events where order_id = ${orderId}`)
  } catch (e) { console.log('  (événements:', e.message.slice(0, 120), ')') }
  try { await sql(`delete from public.affiliate_orders where affiliate_id in ('${adminId}', '${affId}')`) } catch {}
  try { await sql(`delete from public.affiliate_products where sawa9ly_id = ${TEST_SAWA}`) } catch {}
  try { await sql(`delete from public.delivery_rates where wilaya_code = 16`) } catch {}
  try { await sql(`delete from public.profiles where id in ('${adminId}', '${affId}')`) } catch {}
  try { await sql(`delete from auth.users where email in ('${ADMIN_EMAIL}','${AFF_EMAIL}')`) } catch {}
  const rest = await sql(
    `select (select count(*) from public.affiliate_products where sawa9ly_id = ${TEST_SAWA}) as p,
            (select count(*) from public.affiliate_orders where customer_name = 'Client E2E') as o,
            (select count(*) from public.delivery_rates where wilaya_code = 16) as r`,
  ).catch(() => null)
  console.log('  restant après nettoyage :', JSON.stringify(rest))
}

console.log(`\nRésultat : ${passes} OK, ${fails} échec(s)`)
process.exit(fails ? 1 : 0)
