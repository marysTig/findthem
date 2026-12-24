import { api } from '../api.js'

/** Taille d'un lot envoyé à l'API d'import. */
export const IMPORT_BATCH = 500

/**
 * Envoie les lignes produits à l'API par lots. Renvoie le bilan
 * (créés, mis à jour, lignes refusées). `onProgress(done, total)` est appelé
 * après chaque lot.
 */
export async function importProductRows(rows, onProgress) {
  let created = 0
  let updated = 0
  const skipped = []
  for (let i = 0; i < rows.length; i += IMPORT_BATCH) {
    const slice = rows.slice(i, i + IMPORT_BATCH)
    // eslint-disable-next-line no-await-in-loop
    const res = await api('/api/admin/affiliate/products/import', { method: 'POST', body: { rows: slice } })
    created += Number(res.created || 0)
    updated += Number(res.updated || 0)
    for (const s of res.skipped || []) skipped.push({ line: '', sawa9ly_id: s.sawa9ly_id, name: s.name, reason: s.reason })
    onProgress?.(Math.min(i + slice.length, rows.length), rows.length)
  }
  return { created, updated, skipped }
}

/**
 * Lecture d'un fichier CSV produits (UTF-8, virgule, caractères arabes).
 *
 * Colonnes attendues :
 *   name, description, image, category, is_active, created_at, price, images,
 *   subcategory, sawa9ly_id
 *
 * `price` est le prix de base (aucune marge ajoutée). `images` est un JSON
 * d'URL dont la première est la photo principale. Les URL doivent être en
 * https:// ; les autres sont ignorées. Aucun produit absent du fichier n'est
 * supprimé : l'import fait un upsert sur `sawa9ly_id`.
 */

/** Détecte la virgule ou le point-virgule d'après la ligne d'en-tête. */
function detectDelimiter(src) {
  const firstLine = src.split(/\r?\n/, 1)[0] || ''
  const commas = (firstLine.match(/,/g) || []).length
  const semis = (firstLine.match(/;/g) || []).length
  return semis > commas ? ';' : ','
}

/** Parse un CSV en tableau de lignes, guillemets et sauts de ligne compris. */
export function parseCsv(text) {
  let src = String(text || '')
  if (src.charCodeAt(0) === 0xfeff) src = src.slice(1)
  const delimiter = detectDelimiter(src)

  const rows = []
  let row = []
  let field = ''
  let quoted = false

  for (let i = 0; i < src.length; i += 1) {
    const c = src[i]
    if (quoted) {
      if (c === '"') {
        if (src[i + 1] === '"') {
          field += '"'
          i += 1
        } else {
          quoted = false
        }
      } else {
        field += c
      }
      continue
    }
    if (c === '"') {
      quoted = true
      continue
    }
    if (c === delimiter) {
      row.push(field)
      field = ''
      continue
    }
    if (c === '\r') continue
    if (c === '\n') {
      row.push(field)
      rows.push(row)
      row = []
      field = ''
      continue
    }
    field += c
  }
  if (field !== '' || row.length) {
    row.push(field)
    rows.push(row)
  }
  return rows.filter((cells) => cells.some((cell) => String(cell).trim() !== ''))
}

const head = (value) => String(value || '').trim().toLowerCase().replace(/^\ufeff/, '')

/** JSON d'images → tableau d'URL https uniquement. */
function parseImages(raw, fallback) {
  const found = []
  const text = String(raw || '').trim()
  if (text) {
    const push = (v) => {
      const url = String(v || '').trim()
      if (/^https:\/\//i.test(url) && !found.includes(url)) found.push(url)
    }
    if (text.startsWith('[') || text.startsWith('{') || text.startsWith('"')) {
      try {
        const parsed = JSON.parse(text)
        if (Array.isArray(parsed)) parsed.forEach(push)
        else if (typeof parsed === 'string') push(parsed)
        else if (parsed && typeof parsed === 'object') Object.values(parsed).forEach(push)
      } catch {
        text.split(/[|\s]+/).forEach(push)
      }
    } else {
      text.split(/[|\s]+/).forEach(push)
    }
  }
  if (fallback && !found.includes(fallback)) found.unshift(fallback)
  return found
}

const parseActive = (raw) => {
  const v = String(raw ?? '').trim().toLowerCase()
  if (!v) return true
  if (['false', '0', 'non', 'no', 'inactive', 'inactif'].includes(v)) return false
  return true
}

const parsePrice = (raw) => {
  const cleaned = String(raw ?? '')
    .replace(/[^\d.,-]/g, '')
    .replace(/\s/g, '')
  if (!cleaned) return null
  // « 1 250,50 » (virgule décimale) ou « 1250.50 »
  const normalized = cleaned.includes(',') && !cleaned.includes('.')
    ? cleaned.replace(',', '.')
    : cleaned.replace(/,/g, '')
  const value = Number(normalized)
  return Number.isFinite(value) ? value : null
}

const parseDate = (raw) => {
  const text = String(raw || '').trim()
  if (!text) return null
  const date = new Date(text)
  return Number.isNaN(date.getTime()) ? null : date.toISOString()
}

/**
 * Transforme le texte du fichier en lignes prêtes pour `affiliate_import_products`
 * et en liste d'erreurs (lignes ignorées, avec la raison).
 */
export function buildProductRows(text) {
  const table = parseCsv(text)
  if (table.length < 2) {
    return { rows: [], errors: [], total: 0, headers: table[0] || [] }
  }
  const headers = table[0].map(head)
  const index = Object.fromEntries(headers.map((h, i) => [h, i]))
  const cell = (cells, key) => (index[key] == null ? '' : String(cells[index[key]] ?? '').trim())

  const rows = []
  const errors = []
  const seen = new Set()

  for (let i = 1; i < table.length; i += 1) {
    const cells = table[i]
    const line = i + 1
    const rawId = cell(cells, 'sawa9ly_id')
    const name = cell(cells, 'name').slice(0, 300)
    const price = parsePrice(cell(cells, 'price'))

    let reason = ''
    if (!/^\d+$/.test(rawId) || Number(rawId) <= 0) reason = 'sawa9ly_id manquant ou invalide'
    else if (!name) reason = 'nom vide'
    else if (price == null) reason = 'prix absent ou non numérique'
    else if (price < 0) reason = 'prix négatif'
    else if (seen.has(rawId)) reason = 'sawa9ly_id en double dans le fichier'

    if (reason) {
      errors.push({ line, sawa9ly_id: rawId, name, reason })
      continue
    }
    seen.add(rawId)

    const images = parseImages(cell(cells, 'images'), null)
    const main = cell(cells, 'image')
    const mainOk = /^https:\/\//i.test(main) ? main : null
    if (mainOk && !images.includes(mainOk)) images.unshift(mainOk)
    if (main && !mainOk) {
      errors.push({ line, sawa9ly_id: rawId, name, reason: 'image principale ignorée (URL non https)', ignored: true })
    }

    rows.push({
      sawa9ly_id: Number(rawId),
      name,
      description: cell(cells, 'description').slice(0, 5000) || null,
      image: images[0] || null,
      images,
      category: cell(cells, 'category').slice(0, 120) || null,
      subcategory: cell(cells, 'subcategory').slice(0, 120) || null,
      base_price: Math.round(price * 100) / 100,
      is_active: parseActive(cell(cells, 'is_active')),
      created_at: parseDate(cell(cells, 'created_at')),
    })
  }

  return { rows, errors, total: table.length - 1, headers: table[0] }
}

/** Rapport CSV téléchargeable des lignes ignorées. */
export function errorsCsv(errors) {
  const escape = (v) => {
    let s = v == null ? '' : String(v)
    const phone = /^\+\d[\d\s().-]{5,}$/.test(s)
    if (/^[=+\-@\t\r]/.test(s) && !phone) s = "'" + s
    return /[";\n\r,]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  const lines = [['ligne', 'sawa9ly_id', 'nom', 'raison'].map(escape).join(',')]
  for (const e of errors) {
    lines.push([e.line, e.sawa9ly_id, e.name, e.reason].map(escape).join(','))
  }
  return '\uFEFF' + lines.join('\r\n') + '\r\n'
}

export function downloadText(filename, text, type = 'text/csv;charset=utf-8') {
  const blob = new Blob([text], { type })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}
