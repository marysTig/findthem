// Envoie des fichiers SQL à Supabase depuis cet ordinateur, pour éviter le
// copier-coller dans SQL Editor.
//
// Le token reste en local : soit dans la variable SUPABASE_ACCESS_TOKEN, soit
// dans le fichier `leadatlas/.supabase-token` (ignoré par git). Il n'est jamais
// affiché, ni écrit dans le dépôt.
//
//   node scripts/run-affiliate-sql.mjs                     # tous les défauts
//   node scripts/run-affiliate-sql.mjs supabase/affiliate.sql
//   node scripts/run-affiliate-sql.mjs --check             # ne fait rien, montre la config
//
// Token : Supabase → Account → Access Tokens → Generate new token (sbp_...).
import { readFileSync, existsSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')

function readIfExists(path) {
  try {
    return existsSync(path) ? readFileSync(path, 'utf8').trim() : ''
  } catch {
    return ''
  }
}

function projectRefFromEnv() {
  const env = readIfExists(resolve(root, '.env'))
  const m = env.match(/https:\/\/([a-z0-9]+)\.supabase\.co/i)
  return m ? m[1] : ''
}

const args = process.argv.slice(2)
const ref =
  process.env.SUPABASE_PROJECT_REF ||
  process.env.SUPABASE_PROJECT_ID ||
  projectRefFromEnv()

const token =
  process.env.SUPABASE_ACCESS_TOKEN ||
  process.env.SUPABASE_TOKEN ||
  readIfExists(resolve(root, '.supabase-token'))

// Fichiers à exécuter, dans l'ordre. Les défauts suffisent pour l'affiliate.
const files = args.filter((a) => !a.startsWith('--'))
if (files.length === 0) files.push('supabase/affiliate.sql')

const checkOnly = args.includes('--check')

console.log('projet :', ref || '(introuvable — mets SUPABASE_PROJECT_REF)')
console.log('token  :', token ? `présent (${token.slice(0, 4)}…, ${token.length} caractères)` : '(absent)')
console.log('fichiers :', files.join(', '))

if (checkOnly) process.exit(0)

if (!ref) {
  console.error('Projet Supabase introuvable. Ajoute SUPABASE_PROJECT_REF=<ref> à la commande.')
  process.exit(1)
}
if (!token) {
  console.error('Token absent. Mets-le dans leadatlas/.supabase-token ou dans SUPABASE_ACCESS_TOKEN.')
  process.exit(1)
}

async function runSql(sql, label) {
  const res = await fetch(`https://api.supabase.com/v1/projects/${ref}/database/query`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ query: sql }),
  })

  const text = await res.text()
  if (!res.ok) {
    console.error(`\n✗ ${label} : HTTP ${res.status}`)
    console.error(text.slice(0, 2000))
    process.exit(1)
  }
  let parsed = null
  try {
    parsed = JSON.parse(text)
  } catch {
    /* réponse non JSON : on ignore */
  }
  return parsed
}

for (const file of files) {
  const path = resolve(root, file)
  if (!existsSync(path)) {
    console.error(`✗ Fichier absent : ${file}`)
    process.exit(1)
  }
  const sql = readFileSync(path, 'utf8')
  console.log(`\n→ ${file} (${sql.length} caractères)…`)
  await runSql(sql, file)
  console.log(`✓ ${file} exécuté`)
}

// Contrôle final : ce que le cahier des charges demande de vérifier.
const rows = await runSql(
  `select
     (select count(*) from public.wilayas)                as wilayas,
     (select count(*) from public.communes)               as communes,
     (select count(*) from public.affiliate_products)     as produits,
     (select count(*) from public.delivery_rates)         as tarifs`,
  'vérification',
)

console.log('\nRésultat :')
console.log(rows)
