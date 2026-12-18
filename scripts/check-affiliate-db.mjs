// Vérifie que tout ce que le cahier des charges demande est bien en base.
import { readFileSync } from 'node:fs'

const token = readFileSync(new URL('../.supabase-token', import.meta.url), 'utf8').trim()
const ref = 'dbazjkhjnljyonuywscb'

async function q(query) {
  const res = await fetch(`https://api.supabase.com/v1/projects/${ref}/database/query`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query }),
  })
  const text = await res.text()
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${text.slice(0, 500)}`)
  return JSON.parse(text)
}

console.log('tables :', (await q(
  `select table_name from information_schema.tables
    where table_schema = 'public' and table_name like 'affiliate%'
       or (table_schema = 'public' and table_name in ('wilayas','communes','delivery_rates'))
    order by table_name`,
)).map((r) => r.table_name).join(', '))

console.log('fonctions :', (await q(
  `select proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and (proname like 'affiliate%' or proname = 'is_admin')
    order by proname`,
)).map((r) => r.proname).join(', '))

console.log('rls :', JSON.stringify(await q(
  `select tablename, policyname, cmd from pg_policies
    where schemaname = 'public' and tablename like 'affiliate%' or schemaname='public' and tablename in ('wilayas','communes','delivery_rates')
    order by tablename, policyname`,
)))

console.log('colonnes commandes :', (await q(
  `select column_name from information_schema.columns
    where table_schema='public' and table_name='affiliate_orders' order by ordinal_position`,
)).map((r) => r.column_name).join(', '))

const counts = await q(
  `select (select count(*) from public.wilayas) as wilayas,
          (select count(*) from public.communes) as communes,
          (select count(*) from public.delivery_rates) as delivery_rates,
          (select count(*) from public.affiliate_products) as products`,
)
console.log('volumes :', JSON.stringify(counts))

const empty = counts[0]
const missing = []
if (Number(empty.wilayas) === 0) missing.push('wilayas')
if (Number(empty.communes) === 0) missing.push('communes')
if (missing.length) console.log('reste a executer (données vides) :', missing.join(', '))
