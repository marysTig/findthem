// Collects the files that Freebuff Sites should host as static assets.
// The installer itself is uploaded to the site's R2 bucket instead, because it is
// far larger than the 25 MiB per-file static asset limit.

import { cp, mkdir, readdir, rm, stat } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const SITE = join(ROOT, 'site')
const OUT = join(ROOT, 'site-dist')

await rm(OUT, { recursive: true, force: true })
await mkdir(OUT, { recursive: true })

const isBinary = (name) => /\.(exe|dmg|zip)$/i.test(name)

for (const entry of await readdir(SITE, { withFileTypes: true })) {
  const from = join(SITE, entry.name)
  if (entry.isDirectory()) {
    const files = await readdir(from, { withFileTypes: true })
    await mkdir(join(OUT, entry.name), { recursive: true })
    for (const file of files) {
      if (!file.isFile() || isBinary(file.name)) continue
      await cp(join(from, file.name), join(OUT, entry.name, file.name))
    }
    continue
  }
  if (!entry.isFile() || isBinary(entry.name)) continue
  await cp(from, join(OUT, entry.name))
}

const files = []
async function walk(dir, prefix = '') {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) await walk(full, `${prefix}${entry.name}/`)
    else {
      const info = await stat(full)
      files.push(`${prefix}${entry.name} ${(info.size / 1024).toFixed(1)} KB`)
      if (info.size > 25 * 1024 * 1024) throw new Error(`${prefix}${entry.name} exceeds the 25 MiB asset limit`)
    }
  }
}
await walk(OUT)

console.log(`site-dist ready (${files.length} files):`)
for (const file of files) console.log(`  ${file}`)
