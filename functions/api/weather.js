const UPSTREAM = 'https://api.msn.com/weatherfalcon/weather/current'
const PUBLIC_MSN_API_KEY = 'UhJ4G66OjyLbn9mXARgajXLiLw6V75sHnfpU60aJBB'
const BATCH = 50
const MAX = 300
const headers = { 'Cache-Control': 'no-store', Allow: 'POST, OPTIONS' }
const json = (body, status = 200) => Response.json(body, { status, headers })

async function query(points) {
    const url = new URL(UPSTREAM)
    url.search = new URLSearchParams({
        apikey: PUBLIC_MSN_API_KEY, latLongList: points.join('|'), units: 'C', locale: 'en-ca', wrapOData: 'false',
    })
    const response = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(15000) })
    if (!response.ok) {
        return {
            results: [], missing: points, error: `MSN HTTP ${response.status}`,
            retryAfter: response.headers.get('Retry-After'),
        }
    }
    const data = await response.json()
    if (!data.latLongIdMap || !Array.isArray(data.responses)) throw new Error('Unexpected MSN response')
    const byId = new Map(data.responses.map(item => [String(item.source?.id), item]))
    const results = [], missing = []
    for (const point of points) {
        const id = data.latLongIdMap[point]
        const current = id == null ? undefined : byId.get(String(id))?.weather?.[0]?.current
        if (!Number.isFinite(current?.temp) || typeof current?.cap !== 'string') {
            missing.push(point)
            continue
        }
        results.push({ point, id: String(id), temp: current.temp, cap: current.cap, created: current.created ?? null })
    }
    return { results, missing }
}

export async function onRequest({ request }) {
    const start = Date.now()
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers })
    if (request.method !== 'POST') return json({ error: 'POST required' }, 405)
    if (request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
        return json({ error: 'Expected application/json' }, 415)
    }

    let input
    try {
        const reader = request.body?.getReader()
        if (!reader) return json({ error: 'JSON body required' }, 400)
        const decoder = new TextDecoder()
        let body = '', bytes = 0
        while (true) {
            const { value, done } = await reader.read()
            if (done) break
            bytes += value.byteLength
            if (bytes > 32768) {
                await reader.cancel()
                return json({ error: 'Body too large' }, 413)
            }
            body += decoder.decode(value, { stream: true })
        }
        input = JSON.parse(body + decoder.decode())
    } catch {
        return json({ error: 'Invalid JSON' }, 400)
    }
    if (!Array.isArray(input?.points) || !input.points.length || input.points.length > MAX) {
        return json({ error: `points must contain 1–${MAX} [lat, lon] pairs` }, 400)
    }
    const points = []
    for (const p of input.points) {
        if (!Array.isArray(p) || p.length !== 2 || !p.every(Number.isFinite) || Math.abs(p[0]) > 90 || Math.abs(p[1]) > 180) {
            return json({ error: 'Invalid coordinate' }, 400)
        }
        points.push(p.join(','))
    }
    const unique = [...new Set(points)]
    const batches = []
    for (let i = 0; i < unique.length; i += BATCH) batches.push(unique.slice(i, i + BATCH))
    const outcomes = await Promise.all(batches.map(batch =>
        query(batch).catch(() => ({ results: [], missing: batch, error: 'MSN request failed' }))
    ))
    const results = outcomes.flatMap(x => x.results)
    const missing = outcomes.flatMap(x => x.missing)
    const errors = outcomes.filter(x => x.error).map(x => ({ error: x.error, retryAfter: x.retryAfter ?? null }))
    const status = results.length ? 200 : errors.some(x => x.error === 'MSN HTTP 429') ? 429 : 502
    return json({
        requested: points.length, unique: unique.length, msnRequests: batches.length,
        returned: results.length, complete: missing.length === 0, elapsedMs: Date.now() - start,
        results, missing, errors,
    }, status)
}
