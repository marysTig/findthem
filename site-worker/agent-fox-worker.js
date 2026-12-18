// Freebuff Sites worker for the official AGENT FOX site.
//
// Root: the presentation + download page (static assets).
// /app/*: the web app (single-page app), with index.html fallback.
// Downloads: the Windows installer lives in the site's R2 bucket (FILES) and is
// streamed with HTTP Range support so downloads stay resumable.

const INSTALLER_NAME = 'AGENT FOX-Setup-1.0.0.exe'
const INSTALLER_KEY = `downloads/${INSTALLER_NAME}`
const INSTALLER_TYPE = 'application/vnd.microsoft.portable-executable'

// The installer name carries the app version, so each release gets its own key.
const isInstallerKey = (key) => /^downloads\/[A-Za-z0-9._ -]+\.exe$/.test(String(key || ''))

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

async function serveInstaller(request, env, key = INSTALLER_KEY, name = INSTALLER_NAME) {
  if (!env.FILES) {
    return new Response('Installer storage is not configured', {
      status: 503,
      headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
    })
  }
  const head = await env.FILES.head(key)
  if (!head) {
    return new Response('Installer not uploaded yet', {
      status: 404,
      headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
    })
  }

  const size = head.size
  const headers = {
    'Content-Type': INSTALLER_TYPE,
    'Content-Disposition': `attachment; filename="${name}"`,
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

  const key = url.searchParams.get('key') || INSTALLER_KEY
  if (!isInstallerKey(key)) return json({ error: 'invalid installer key' }, 400)
  const name = key.split('/').pop()

  if (action === 'begin' && request.method === 'POST') {
    const upload = await env.FILES.createMultipartUpload(key, {
      httpMetadata: {
        contentType: INSTALLER_TYPE,
        contentDisposition: `attachment; filename="${name}"`,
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
    const upload = env.FILES.resumeMultipartUpload(key, uploadId)
    const part = await upload.uploadPart(partNumber, request.body)
    return json({ partNumber: part.partNumber, etag: part.etag })
  }

  if (action === 'complete' && request.method === 'POST') {
    const uploadId = url.searchParams.get('uploadId')
    if (!uploadId) return json({ error: 'uploadId is required' }, 400)
    const body = await request.json().catch(() => null)
    const parts = body && Array.isArray(body.parts) ? body.parts : null
    if (!parts || parts.length === 0) return json({ error: 'parts are required' }, 400)
    const upload = env.FILES.resumeMultipartUpload(key, uploadId)
    const object = await upload.complete(parts)
    return json({ key: object.key, size: object.size, etag: object.httpEtag })
  }

  return json({ error: 'unknown upload action' }, 404)
}

// Top-level app routes. The web app keeps its own routes (/login, /signup…) at
// the site root, so a direct visit or a refresh must return the app, not the
// landing page.
const APP_ROUTES = new Set(['/login', '/signup', '/forgot', '/reset', '/pricing'])

// Google Places proxy: the API key stays on the server as the secret
// GOOGLE_PLACES_API_KEY, so it never reaches the browser.
const PLACES_SEARCH_URL = 'https://places.googleapis.com/v1/places:searchText'
const PLACES_FIELDS = [
  'id',
  'displayName',
  'formattedAddress',
  'addressComponents',
  'location',
  'nationalPhoneNumber',
  'internationalPhoneNumber',
  'websiteUri',
  'googleMapsUri',
  'rating',
  'userRatingCount',
  'businessStatus',
  'primaryTypeDisplayName',
].map((f) => `places.${f}`).join(',')

function sameOrigin(request, url) {
  const origin = request.headers.get('origin')
  if (origin) {
    try {
      return new URL(origin).host === url.host
    } catch {
      return false
    }
  }
  const referer = request.headers.get('referer')
  if (referer) {
    try {
      return new URL(referer).host === url.host
    } catch {
      return false
    }
  }
  return false
}

async function handlePlaces(request, env, url) {
  if (url.pathname === '/api/places/status') {
    return json({ configured: Boolean(env.GOOGLE_PLACES_API_KEY) })
  }
  if (request.method !== 'POST') {
    return json({ error: 'method not allowed' }, 405)
  }
  if (!sameOrigin(request, url) && request.headers.get('x-agent-fox-client') !== 'desktop') {
    return json({ error: 'forbidden' }, 403)
  }
  if (!env.GOOGLE_PLACES_API_KEY) return json({ error: 'places_not_configured' }, 503)

  const raw = await request.text()
  if (raw.length > 4000) return json({ error: 'request too large' }, 413)

  let input
  try {
    input = JSON.parse(raw || '{}')
  } catch {
    return json({ error: 'invalid JSON body' }, 400)
  }

  const body = {
    textQuery: String(input.textQuery || '').slice(0, 300),
    pageSize: Math.min(Math.max(Number(input.pageSize) || 20, 1), 20),
    languageCode: 'en',
  }
  if (!body.textQuery) return json({ error: 'textQuery is required' }, 400)
  if (input.pageToken) body.pageToken = String(input.pageToken).slice(0, 1000)

  const upstream = await fetch(PLACES_SEARCH_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Goog-Api-Key': env.GOOGLE_PLACES_API_KEY,
      'X-Goog-FieldMask': PLACES_FIELDS,
    },
    body: JSON.stringify(body),
  })

  const text = await upstream.text()
  return new Response(text, {
    status: upstream.status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  })
}

async function serveAsset(request, env, url) {
  const pathname = url.pathname
  const last = pathname.split('/').pop() || ''
  const hasExtension = /\.[a-z0-9]+$/i.test(last)

  // App routes (e.g. /app/affiliate) have no file on disk. Asking ASSETS for
  // them first makes Cloudflare answer a 307 redirect to /app/, which drops
  // the route. Serve the app shell directly for extension-less app paths.
  // Note: fetching '/app/index.html' is itself answered with a 307 to '/app/',
  // so the shell must be requested by its directory URL '/app/'.
  const isAppPath =
    pathname === '/app' || pathname.startsWith('/app/') || APP_ROUTES.has(pathname)
  if (isAppPath && !hasExtension) {
    return env.ASSETS.fetch(new Request(new URL('/app/', url), request))
  }

  const response = await env.ASSETS.fetch(request)
  if (response.status !== 404) return response

  const fallback = isAppPath ? '/app/' : '/'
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

    if (pathname.startsWith('/downloads/') && /\.exe$/i.test(pathname)) {
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        return new Response('Method not allowed', { status: 405, headers: { Allow: 'GET, HEAD' } })
      }
      const key = pathname.slice(1)
      if (!isInstallerKey(key)) return new Response('Not found', { status: 404 })
      return serveInstaller(request, env, key, key.split('/').pop())
    }

    if (url.pathname.startsWith('/__upload/')) {
      return handleUpload(request, env, url)
    }

    if (url.pathname === '/api/places/search' || url.pathname === '/api/places/status') {
      return handlePlaces(request, env, url)
    }

    return serveAsset(request, env, url)
  },
}