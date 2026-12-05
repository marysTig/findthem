import { join, extname, normalize } from 'node:path'

const SITE = join(import.meta.dir, '..', 'site')
const PORT = Number(process.env.PORT || 4173)

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.exe': 'application/octet-stream',
  '.dmg': 'application/x-apple-diskimage',
  '.zip': 'application/zip',
  '.txt': 'text/plain; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
}

const server = Bun.serve({
  port: PORT,
  hostname: '127.0.0.1',
  async fetch(req) {
    const url = new URL(req.url)
    let path = decodeURIComponent(url.pathname)
    if (path.endsWith('/')) path += 'index.html'
    const target = normalize(join(SITE, path))
    if (!target.startsWith(SITE)) return new Response('Forbidden', { status: 403 })
    const file = Bun.file(target)
    if (!(await file.exists())) {
      return new Response('Not found', { status: 404, headers: { 'Content-Type': 'text/plain' } })
    }
    return new Response(req.method === 'HEAD' ? null : file, {
      headers: {
        'Content-Type': MIME[extname(target).toLowerCase()] || 'application/octet-stream',
        'Content-Length': String(file.size),
        'Cache-Control': 'no-cache',
        'Accept-Ranges': 'none',
      },
    })
  },
})

console.log(`FindThem download page on http://127.0.0.1:${server.port}`)
