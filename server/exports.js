import * as XLSX from 'xlsx'

export const COLUMNS = [
  { key: 'name', label: 'Business name' },
  { key: 'category', label: 'Category' },
  { key: 'country', label: 'Country' },
  { key: 'region', label: 'Region / state' },
  { key: 'city', label: 'City' },
  { key: 'address', label: 'Address' },
  { key: 'phone', label: 'Public business phone' },
  { key: 'email', label: 'Public business email' },
  { key: 'website', label: 'Website' },
  { key: 'source', label: 'Source' },
  { key: 'license', label: 'Source licence' },
  { key: 'dataType', label: 'Data type' },
  { key: 'verification', label: 'Verification status' },
  { key: 'score', label: 'Lead quality score' },
  { key: 'verified', label: 'Date last verified' },
  { key: 'sourceUrl', label: 'Source record URL' },
]

export function toRows(leads) {
  return leads.map((l) => ({
    name: l.name || '',
    category: l.categoryLabel || '',
    country: l.country || '',
    region: l.region || '',
    city: l.city || '',
    address: l.address || '',
    phone: l.phone || '',
    email: l.email || '',
    website: l.website || '',
    source: l.sourceLabel || l.source || '',
    license: l.source === 'demo' ? 'FindThem sample data' : 'Google Maps Platform',
    dataType: l.source === 'demo' ? 'DEMO SAMPLE — not a real business' : 'Live provider data',
    verification: l.verificationStatus || 'unverified',
    score: l.qualityScore ?? 0,
    verified: l.lastVerifiedAt ? String(l.lastVerifiedAt).slice(0, 10) : '',
    sourceUrl: l.sourceUrl || '',
  }))
}

function csvCell(value) {
  let s = value == null ? '' : String(value)
  const phone = /^\+\d[\d\s().-]{5,}$/.test(s)
  if (/^[=+\-@\t\r]/.test(s) && !phone) s = "'" + s
  return /[",\n\r;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

export function toCsv(rows) {
  const header = COLUMNS.map((c) => csvCell(c.label)).join(',')
  const body = rows.map((r) => COLUMNS.map((c) => csvCell(r[c.key])).join(','))
  // BOM keeps accents readable in Excel on Windows.
  return '\uFEFF' + [header, ...body].join('\r\n') + '\r\n'
}

export function toXlsx(rows) {
  const data = rows.map((r) => {
    const obj = {}
    for (const c of COLUMNS) obj[c.label] = r[c.key]
    return obj
  })
  const sheet = XLSX.utils.json_to_sheet(data, { header: COLUMNS.map((c) => c.label) })
  sheet['!cols'] = COLUMNS.map((c) => ({ wch: Math.min(Math.max(c.label.length + 4, 14), 42) }))
  const book = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(book, sheet, 'Leads')
  return XLSX.write(book, { type: 'buffer', bookType: 'xlsx' })
}

export function slug(value) {
  return String(value || 'leads')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '')
    .slice(0, 48) || 'leads'
}
