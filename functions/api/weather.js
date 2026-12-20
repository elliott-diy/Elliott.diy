const UPSTREAM = 'https://api.msn.com/weatherfalcon/weather/current'
const PUBLIC_MSN_API_KEY = 'UhJ4G66OjyLbn9mXARgajXLiLw6V75sHnfpU60aJBB'
const BATCH = 50
const MAX = 300
const headers = { 'Cache-Control': 'no-store', Allow: 'POST, OPTIONS' }
const json = (body, status = 200) => Response.json(body, { status, headers })

// Diagnostics intentionally contain only fixed labels, counts and HTTP metadata.
function errorType(error) {
    const name = error?.name
    return ['AbortError', 'TimeoutError', 'TypeError', 'SyntaxError', 'RangeError', 'Error'].includes(name)
        ? name : 'UnknownError'
}

function errorCategory(error) {
    const message = typeof error?.message === 'string' ? error.message : ''
    if (error?.name === 'TimeoutError' || /timed?\s*out|timeout/i.test(message)) return 'timeout'
    if (error?.name === 'AbortError') return 'abort'
    if (/redirect/i.test(message)) return 'redirect'
    if (/\bdns\b|enotfound|eai_again/i.test(message)) return 'dns'
    if (/\btls\b|\bssl\b|certificate/i.test(message)) return 'tls'
    if (/network|fetch failed|connection/i.test(message)) return 'network'
    return 'other'
}

function mediaType(response) {
    const type = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase()
    return ['application/json', 'application/problem+json', 'text/html', 'text/plain', 'application/xml', 'text/xml'].includes(type)
        ? type : type ? 'other' : null
}

function valueType(value) {
    return value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value
}

// Detect numeric-equivalent coordinate keys without changing the exact-key lookup.
function normalizedPoint(point) {
    const [lat, lon, ...rest] = point.split(',')
    if (rest.length || !lat?.trim() || !lon?.trim()) return null
    const pair = [Number(lat), Number(lon)]
    return pair.every(Number.isFinite) ? pair.join(',') : null
}

async function query(points, diagnostic) {
    diagnostic.stage = 'fetch'

    const url = new URL(UPSTREAM)
    url.search = new URLSearchParams({
        apikey: PUBLIC_MSN_API_KEY, latLongList: points.join('|'), units: 'C', locale: 'en-ca', wrapOData: 'false',
    })
    const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(15000) })
    diagnostic.httpStatus = response.status
    diagnostic.contentType = mediaType(response)
    diagnostic.stage = 'http'
    if (!response.ok) {
        return {
            results: [], missing: points, error: `MSN HTTP ${response.status}`,
            retryAfter: response.headers.get('Retry-After'),
        }
    }
    diagnostic.stage = 'json'
    const data = await response.json()
    diagnostic.stage = 'schema'
    diagnostic.schema = {
        root: valueType(data),
        latLongIdMap: valueType(data?.latLongIdMap),
        responses: valueType(data?.responses),
        mappingKeys: data?.latLongIdMap && typeof data.latLongIdMap === 'object'
            ? Object.keys(data.latLongIdMap).length : null,
        responseItems: Array.isArray(data?.responses) ? data.responses.length : null,
    }
    if (!data?.latLongIdMap || !Array.isArray(data.responses)) throw new Error('Unexpected MSN response')
    diagnostic.stage = 'mapping'
    const normalizedKeys = new Set(Object.keys(data.latLongIdMap).map(normalizedPoint))
    diagnostic.mapping = {
        noCoordinateId: 0, numericEquivalentKey: 0, noResponseId: 0,
        noCurrentWeather: 0, invalidTemperature: 0, invalidCondition: 0,
    }
    const byId = new Map(data.responses.map(item => [String(item.source?.id), item]))
    const results = [], missing = []
    for (const point of points) {
        const id = data.latLongIdMap[point]
        const item = id == null ? undefined : byId.get(String(id))
        const current = item?.weather?.[0]?.current
        if (id == null) {
            diagnostic.mapping.noCoordinateId++
            if (normalizedKeys.has(point)) diagnostic.mapping.numericEquivalentKey++
        } else if (!item) {
            diagnostic.mapping.noResponseId++
        } else if (current == null) {
            diagnostic.mapping.noCurrentWeather++
        } else {
            if (!Number.isFinite(current.temp)) diagnostic.mapping.invalidTemperature++
            if (typeof current.cap !== 'string') diagnostic.mapping.invalidCondition++
        }
        if (!Number.isFinite(current?.temp) || typeof current?.cap !== 'string') {
            missing.push(point)
            continue
        }
        results.push({ point, id: String(id), temp: current.temp, cap: current.cap, created: current.created ?? null })
    }
    diagnostic.stage = 'complete'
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
    const outcomes = await Promise.all(batches.map(async (batch, index) => {
        const started = Date.now()
        const diagnostic = { batch: index + 1, requested: batch.length }
        let outcome
        try {
            outcome = await query(batch, diagnostic)
        } catch (error) {
            // Never log raw exceptions, stacks, URLs, response bodies or coordinates.
            diagnostic.exception = errorType(error)
            diagnostic.exceptionCategory = errorCategory(error)
            outcome = { results: [], missing: batch, error: 'MSN request failed' }
        }
        Object.assign(diagnostic, {
            returned: outcome.results.length,
            missing: outcome.missing.length,
            elapsedMs: Date.now() - started,
        })
        console.log('Weather2Geo MSN batch', diagnostic)
        return { ...outcome, diagnostic }
    }))
    const results = outcomes.flatMap(x => x.results)
    const missing = outcomes.flatMap(x => x.missing)
    const errors = outcomes.filter(x => x.error).map(x => ({ error: x.error, retryAfter: x.retryAfter ?? null }))
    // Temporary diagnostic status to avoid the generic gateway error page.
    const status = results.length ? 200 : errors.some(x => x.error === 'MSN HTTP 429') ? 429 : 422
    return json({
        requested: points.length, unique: unique.length, msnRequests: batches.length,
        returned: results.length, complete: missing.length === 0, elapsedMs: Date.now() - start,
        results, missing, errors,
        ...(missing.length ? { diagnostics: outcomes.filter(x => x.missing.length).map(x => x.diagnostic) } : {}),
    }, status)
}
