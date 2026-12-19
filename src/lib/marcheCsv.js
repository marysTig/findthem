import { api } from '../api.js'
import { parseCsv } from './affiliateCsv.js'

/**
 * Lecture d'un fichier CSV de groupes pour le marché algérien (UTF-8, virgule
 * ou point-virgule). Les colonnes sont reconnues en français et en anglais :
 *
 *   nom / groupe / name, categorie / category, description, image,
 *   prix / price, fournisseur / supplier, telephone / phone,
 *   lien / link / url, wilaya / ville / city, produits / items
 *
 * Un fichier sans en-tête reconnu reste accepté : 1re colonne = nom,
 * 2e = catégorie, 3e = description, le reste = détail.
 */

export const GROUPS_IMPORT_BATCH = 500

const norm = (value) =>
  String(value || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')

const ALIASES = {
  name: ['nom', 'name', 'groupe', 'group', 'groupes', 'groups', 'titre', 'title', 'libelle', 'designation', 'intitule'],
  category: ['categorie', 'category', 'type', 'secteur', 'domaine', 'famille', 'rayon'],
  description: ['description', 'desc', 'details', 'detail', 'presentation', 'info', 'informations'],
  image: ['image', 'image_url', 'photo', 'logo', 'visuel', 'miniature'],
  price: ['prix', 'price', 'tarif', 'montant', 'prix_gros', 'prix_groupe', 'prix_unitaire'],
  supplier: ['fournisseur', 'supplier', 'vendeur', 'grossiste', 'boutique', 'magasin', 'partenaire', 'marque'],
  phone: ['telephone', 'phone', 'tel', 'contact', 'whatsapp', 'numero', 'mobile'],
  link: ['lien', 'link', 'url', 'lien_groupe', 'groupe_lien', 'group_link', 'invite', 'invitation', 'lien_invitation', 'lien_whatsapp', 'whatsapp_link', 'lien_telegram', 'telegram_link'],
  wilaya: ['wilaya', 'ville', 'city', 'region', 'localisation', 'adresse', 'lieu'],
  items: ['produits', 'products', 'articles', 'contenu', 'contenu_groupe', 'liste', 'liste_produits', 'elements', 'items'],
  active: ['actif', 'active', 'is_active', 'statut', 'status'],
  sort_order: ['ordre', 'order', 'position', 'rang', 'tri', 'sort_order'],
}

function detectColumns(headers) {
  const keys = headers.map(norm)
  const map = {}
  for (const [field, aliases] of Object.entries(ALIASES)) {
    const idx = keys.findIndex((k) => aliases.includes(k))
    if (idx >= 0) map[field] = idx
  }
  return map
}

function parsePrice(raw) {
  const cleaned = String(raw ?? '').replace(/[^\d.,-]/g, '').trim()
  if (!cleaned) return null
  const normalized = cleaned.includes(',') && !cleaned.includes('.')
    ? cleaned.replace(',', '.')
    : cleaned.replace(/,/g, '')
  const value = Number(normalized)
  return Number.isFinite(value) ? value : null
}

const parseActive = (raw) => {
  const v = String(raw ?? '').trim().toLowerCase()
  if (!v) return true
  return !['false', '0', 'non', 'no', 'inactive', 'inactif'].includes(v)
}

const cleanImage = (raw) => {
  const url = String(raw || '').trim()
  return /^https:\/\//i.test(url) ? url : null
}

export const cleanGroupLink = (raw) => {
  let url = String(raw || '').trim()
  if (!url) return null
  if (url.startsWith('//')) url = `https:${url}`
  else if (/^(t\.me|telegram\.me|chat\.whatsapp\.com|wa\.me|www\.)/i.test(url)) url = `https://${url}`
  return /^https?:\/\//i.test(url) ? url.slice(0, 1000) : null
}

function parseItems(raw) {
  return String(raw || '')
    .split(/[|;\n\r•]+/)
    .map((item) => item.trim().replace(/^[-–—*•]\s*/, ''))
    .filter(Boolean)
    .slice(0, 80)
    .map((item) => item.slice(0, 160))
}

function buildGroupRow(name, cells, map, headers, rawRow) {
  const cell = (field) => (map[field] == null ? '' : String(cells[map[field]] ?? '').trim())

  const extra = {}
  if (headers.length) {
    headers.forEach((header, index) => {
      const key = norm(header)
      if (!key) return
      const used = Object.values(map).includes(index)
      const value = String(cells[index] ?? '').trim()
      if (!used && value) extra[header.trim() || key] = value.slice(0, 500)
    })
  }
  if (!headers.length) {
    rawRow.slice(3).forEach((value, i) => {
      const text = String(value ?? '').trim()
      if (text) extra[`colonne_${i + 4}`] = text.slice(0, 500)
    })
  }

  const items = parseItems(cell('items'))

  const price = parsePrice(cell('price'))
  return {
    name: name.slice(0, 200),
    category: cell('category').slice(0, 120) || null,
    description: cell('description').slice(0, 4000) || null,
    image: cleanImage(cell('image')),
    price: price == null ? null : Math.round(price * 100) / 100,
    supplier: cell('supplier').slice(0, 160) || null,
    phone: cell('phone').slice(0, 40) || null,
    link: cleanGroupLink(cell('link')),
    wilaya: cell('wilaya').slice(0, 120) || null,
    items: items.slice(0, 80),
    extra,
    is_active: parseActive(cell('active')),
    sort_order: Number.isFinite(Number(cell('sort_order'))) && cell('sort_order') !== '' ? Math.trunc(Number(cell('sort_order'))) : 0,
  }
}

/**
 * Transforme le texte du CSV en lignes prêtes pour l'import admin.
 * Renvoie { rows, errors, total, headers, mapped }.
 */
export function buildGroupRows(text) {
  const table = parseCsv(text)
  if (!table.length) return { rows: [], errors: [], total: 0, headers: [], mapped: false }

  const first = table[0]
  const mappedCols = detectColumns(first)
  const mapped = Boolean(mappedCols.name)
  const headers = mapped ? first.map((h) => String(h || '').trim()) : []
  const map = mapped ? mappedCols : { name: 0, category: 1, description: 2 }

  const rows = []
  const errors = []
  const seen = new Set()
  const start = mapped ? 1 : 0

  for (let i = start; i < table.length; i += 1) {
    const cells = table[i]
    const line = i + 1
    const name = String(cells[map.name] ?? '').trim()
    if (!name) {
      errors.push({ line, name: '', reason: 'nom de groupe vide' })
      continue
    }
    if (seen.has(name.toLowerCase())) {
      errors.push({ line, name, reason: 'groupe en double dans le fichier' })
      continue
    }
    seen.add(name.toLowerCase())
    rows.push(buildGroupRow(name, cells, map, headers, cells))
  }

  return { rows, errors, total: table.length - start, headers, mapped }
}

/** Envoie les groupes par lots à l'API admin. */
export async function importGroupRows(rows, onProgress) {
  let created = 0
  let updated = 0
  const skipped = []
  for (let i = 0; i < rows.length; i += GROUPS_IMPORT_BATCH) {
    const slice = rows.slice(i, i + GROUPS_IMPORT_BATCH)
    // eslint-disable-next-line no-await-in-loop
    const res = await api('/api/admin/marche/groups/import', { method: 'POST', body: { rows: slice } })
    created += Number(res.created || 0)
    updated += Number(res.updated || 0)
    for (const s of res.skipped || []) skipped.push(s)
    onProgress?.(Math.min(i + slice.length, rows.length), rows.length)
  }
  return { created, updated, skipped }
}
