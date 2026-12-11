// Uploads the built installer to the Freebuff site's R2 bucket in multipart parts.
//
//   SITE_URL=https://<preview>.freebuff.page UPLOAD_TOKEN=<secret> \
//     bun run scripts/upload-installer.mjs [path-to-installer]

import { createHash } from 'node:crypto'
import { readFile, stat } from 'node:fs/promises'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const { version } = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'))
const NAME = `AGENT FOX-Setup-${version}.exe`
const KEY = `downloads/${NAME}`
const FILE = process.argv[2] || join(ROOT, 'release', NAME)
const SITE_URL = (process.env.SITE_URL || '').replace(/\/$/, '')
const TOKEN = process.env.UPLOAD_TOKEN || ''
const PART_SIZE = 16 * 1024 * 1024

if (!SITE_URL) throw new Error('SITE_URL is required (the deployed site origin)')
if (!TOKEN) throw new Error('UPLOAD_TOKEN is required')

const info = await stat(FILE)
const bytes = await readFile(FILE)
const digest = createHash('sha256').update(bytes).digest('hex')
console.log(`${FILE}\n  ${(info.size / 1024 / 1024).toFixed(1)} MB · sha256 ${digest}`)

const auth = { Authorization: `Bearer ${TOKEN}` }

const begin = await fetch(`${SITE_URL}/__upload/begin?key=${encodeURIComponent(KEY)}`, { method: 'POST', headers: auth })
if (!begin.ok) throw new Error(`begin failed: ${begin.status} ${await begin.text()}`)
const { uploadId, key } = await begin.json()
console.log(`  multipart upload ${uploadId} for ${key}`)

const parts = []
const total = Math.ceil(bytes.length / PART_SIZE)
for (let index = 0; index < total; index += 1) {
  const partNumber = index + 1
  const chunk = bytes.subarray(index * PART_SIZE, Math.min((index + 1) * PART_SIZE, bytes.length))
  const res = await fetch(`${SITE_URL}/__upload/part?key=${encodeURIComponent(KEY)}&uploadId=${encodeURIComponent(uploadId)}&partNumber=${partNumber}`, {
    method: 'PUT',
    headers: { ...auth, 'Content-Type': 'application/octet-stream' },
    body: chunk,
  })
  if (!res.ok) throw new Error(`part ${partNumber} failed: ${res.status} ${await res.text()}`)
  const saved = await res.json()
  parts.push({ partNumber: saved.partNumber, etag: saved.etag })
  console.log(`  part ${partNumber}/${total} → ${(chunk.length / 1024 / 1024).toFixed(1)} MB`)
}

const complete = await fetch(`${SITE_URL}/__upload/complete?key=${encodeURIComponent(KEY)}&uploadId=${encodeURIComponent(uploadId)}`, {
  method: 'POST',
  headers: { ...auth, 'Content-Type': 'application/json' },
  body: JSON.stringify({ parts }),
})
if (!complete.ok) throw new Error(`complete failed: ${complete.status} ${await complete.text()}`)
const done = await complete.json()
console.log(`  stored ${done.key} · ${done.size} bytes`)

const head = await fetch(`${SITE_URL}/downloads/${encodeURIComponent(NAME)}`, { method: 'HEAD' })
console.log(`  HEAD ${head.status} · content-length ${head.headers.get('content-length')} · accept-ranges ${head.headers.get('accept-ranges')}`)
if (Number(head.headers.get('content-length')) !== bytes.length) throw new Error('served size does not match the local file')
