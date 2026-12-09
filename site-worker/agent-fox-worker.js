// Freebuff Sites worker for the official AGENT FOX site.
//
// Root: the presentation + download page (static assets).
// /app/*: the web app (single-page app), with index.html fallback.
// Downloads: the Windows installer lives in the site's R2 bucket (FILES) and is
// streamed with HTTP Range support so downloads stay resumable.

const INSTALLER_KEY = 'downloads/AGENT FOX-Setup-1.0.0.exe'
const INSTALLER_NAME = 'AGENT FOX-Setup-1.0.0.exe'
const INSTALLER_TYPE = 'application/vnd.microsoft.portable-executable'

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  })

function parseRange(header, size) {
  const match = /^bytes=(\d*)-(\d*)$/.exec(String(header || '').trim())
  if (!match) return null
  const [, rawStart, rawEnd] = match
  let start
  let end
  if (rawStart === '') {
    const suffix = Number(rawEnd)
    if (!Number.isFinite(suffix) || suffix <= 0) return null
    start = Math.max(0, size - suffix)
    end = size - 1
  } else {
    start = Number(rawStart)
    end = rawEnd === '' ? size - 1 : Number(rawEnd)
  }
  if (!Number.isFinite(start) || !Number.isFinite(end)) return null
  if (start > end || start >= size) return 'unsatisfiable'
  return { start, end: Math.min(end, size - 1) }
}

async function serveInstaller(request, env) {
  if (!env.FILES) {
    return new Response('Installer storage is not configured', {
      status: 503,
      headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
    })
  }
  const head = await env.FILES.head(INSTALLER_KEY)
  if (!head) {
    return new Response('Installer not uploaded yet', {
      status: 404,
      headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
    })
  }

  const size = head.size
  const headers = {
    'Content-Type': INSTALLER_TYPE,
    'Content-Disposition': `attachment; filename="${INSTALLER_NAME}"`,
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'public, max-age=300',
    ETag: head.httpEtag,
  }

  let status = 200
  let start = 0
  let end = size - 1

  const requested = request.headers.get('range')
  if (requested) {
    const parsed = parseRange(requested, size)
    if (parsed === 'unsatisfiable') {
      return new Response('Range not satisfiable', {
        status: 416,
        headers: { 'Content-Range': `bytes */${size}` },
      })
    }
    if (parsed) {
      status = 206
      start = parsed.start
      end = parsed.end
      headers['Content-Range'] = `bytes ${start}-${end}/${size}`
    }
  }

  const length = end - start + 1
  headers['Content-Length'] = String(length)

  if (request.method === 'HEAD') return new Response(null, { status, headers })

  const object = await env.FILES.get(INSTALLER_KEY, { range: { offset: start, length } })
  if (!object) return new Response('Installer not uploaded yet', { status: 404 })

  return new Response(object.body, { status, headers })
}

async function handleUpload(request, env, url) {
  if (!env.UPLOAD_TOKEN) return json({ error: 'upload disabled: UPLOAD_TOKEN is not set' }, 503)
  const auth = request.headers.get('authorization') || ''
  if (auth !== `Bearer ${env.UPLOAD_TOKEN}`) return json({ error: 'unauthorized' }, 401)
  if (!env.FILES) return json({ error: 'FILES binding missing' }, 503)

  const action = url.pathname.slice('/__upload/'.length)

  if (action === 'begin' && request.method === 'POST') {
    const upload = await env.FILES.createMultipartUpload(INSTALLER_KEY, {
      httpMetadata: {
        contentType: INSTALLER_TYPE,
        contentDisposition: `attachment; filename="${INSTALLER_NAME}"`,
      },
    })
    return json({ key: upload.key, uploadId: upload.uploadId })
  }

  if (action === 'part' && request.method === 'PUT') {
    const uploadId = url.searchParams.get('uploadId')
    const partNumber = Number(url.searchParams.get('partNumber'))
    if (!uploadId || !Number.isInteger(partNumber) || partNumber < 1) {
      return json({ error: 'uploadId and partNumber are required' }, 400)
    }
    const upload = env.FILES.resumeMultipartUpload(INSTALLER_KEY, uploadId)
    const part = await upload.uploadPart(partNumber, request.body)
    return json({ partNumber: part.partNumber, etag: part.etag })
  }

  if (action === 'complete' && request.method === 'POST') {
    const uploadId = url.searchParams.get('uploadId')
    if (!uploadId) return json({ error: 'uploadId is required' }, 400)
    const body = await request.json().catch(() => null)
    const parts = body && Array.isArray(body.parts) ? body.parts : null
    if (!parts || parts.length === 0) return json({ error: 'parts are required' }, 400)
    const upload = env.FILES.resumeMultipartUpload(INSTALLER_KEY, uploadId)
    const object = await upload.complete(parts)
    return json({ key: object.key, size: object.size, etag: object.httpEtag })
  }

  return json({ error: 'unknown upload action' }, 404)
}

// Top-level app routes. The web app keeps its own routes (/login, /signup…) at
// the site root, so a direct visit or a refresh must return the app, not the
// landing page.
const APP_ROUTES = new Set(['/login', '/signup', '/forgot', '/reset', '/pricing'])

async function serveAsset(request, env, url) {
  const response = await env.ASSETS.fetch(request)
  if (response.status !== 404) return response

  const pathname = url.pathname
  const fallback = pathname === '/app' || pathname.startsWith('/app/') || APP_ROUTES.has(pathname)
    ? '/app/index.html'
    : '/index.html'
  return env.ASSETS.fetch(new Request(new URL(fallback, url), request))
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url)

    // The installer name contains a space, so browsers request it as %20.
    let pathname = url.pathname
    try {
      pathname = decodeURIComponent(url.pathname)
    } catch {
      pathname = url.pathname
    }

    if (pathname === `/downloads/${INSTALLER_NAME}`) {
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        return new Response('Method not allowed', { status: 405, headers: { Allow: 'GET, HEAD' } })
      }
      return serveInstaller(request, env)
    }

    if (url.pathname.startsWith('/__upload/')) {
      return handleUpload(request, env, url)
    }

    return serveAsset(request, env, url)
  },
}