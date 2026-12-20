import assert from 'node:assert/strict'
import { test } from 'node:test'
import { onRequest } from '../functions/api/weather.js'

const point = [49.2827, -123.1207]
const key = point.join(',')
const current = { temp: 8, cap: 'Cloudy' }
const payload = (map = { [key]: '1' }, responses = [{ source: { id: '1' }, weather: [{ current }] }]) =>
    ({ latLongIdMap: map, responses })

async function request(mockFetch, points = [point], options = {}) {
    const calls = [], logs = []
    const formerFetch = globalThis.fetch, formerLog = console.log
    globalThis.fetch = async (url, init) => {
        calls.push({ url, init })
        return mockFetch(url, init)
    }
    console.log = (...args) => logs.push(args)
    try {
        const response = await onRequest({ request: new Request('https://example.test/api/weather', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ points }), ...options,
        }) })
        return { status: response.status, body: response.status === 204 ? null : await response.json(), calls, logs }
    } finally {
        globalThis.fetch = formerFetch
        console.log = formerLog
    }
}

test('success preserves result shape and upstream request options', async () => {
    const r = await request(() => Response.json(payload()))
    assert.equal(r.status, 200)
    assert.deepEqual(r.body.results, [{ point: key, id: '1', ...current, created: null }])
    assert.equal(r.body.diagnostics, undefined)
    assert.equal(r.logs[0][1].httpStatus, 200)
    assert.equal(r.logs[0][1].stage, 'complete')
    assert.equal(r.calls[0].init.redirect, 'error')
    assert.ok(r.calls[0].init.signal instanceof AbortSignal)
})

test('403 and 429 preserve upstream status and retry behavior', async () => {
    for (const status of [403, 429]) {
        const r = await request(() => new Response('upstream error', { status, headers: { 'Retry-After': '10' } }))
        assert.equal(r.status, status === 429 ? 429 : 422)
        assert.deepEqual(r.body.errors, [{ error: 'MSN HTTP ' + status, retryAfter: '10' }])
        assert.equal(r.body.diagnostics[0].httpStatus, status)
        assert.equal(r.body.diagnostics[0].stage, 'http')
    }
})

test('fetch failure logs only safe exception classifications', async () => {
    const r = await request(url => { throw new TypeError('redirect rejected: ' + url) })
    assert.equal(r.status, 422)
    assert.deepEqual(r.body.errors, [{ error: 'MSN request failed', retryAfter: null }])
    assert.equal(r.body.diagnostics[0].stage, 'fetch')
    assert.equal(r.body.diagnostics[0].exception, 'TypeError')
    assert.equal(r.body.diagnostics[0].exceptionCategory, 'redirect')
    const serialized = JSON.stringify([r.logs, r.body.diagnostics])
    assert.ok(!serialized.includes('apikey'))
    assert.ok(!serialized.includes(r.calls[0].url.searchParams.get('apikey')))
    assert.ok(!serialized.includes(r.calls[0].url.href))
    assert.ok(!serialized.includes(key))
})

test('invalid JSON and unexpected schemas are differentiated', async () => {
    const malformed = await request(() => new Response('<html>secret upstream body</html>', { headers: { 'Content-Type': 'text/html' } }))
    assert.equal(malformed.status, 422)
    assert.equal(malformed.body.diagnostics[0].stage, 'json')
    assert.equal(malformed.body.diagnostics[0].exception, 'SyntaxError')
    assert.ok(!JSON.stringify(malformed.logs).includes('secret upstream body'))
    for (const data of [null, { responses: [] }]) {
        const r = await request(() => Response.json(data))
        assert.equal(r.status, 422)
        assert.equal(r.body.diagnostics[0].stage, 'schema')
        assert.equal(r.body.diagnostics[0].schema.latLongIdMap, 'undefined')
    }
})

test('numeric-equivalent coordinate key is diagnosed but not substituted', async () => {
    const r = await request(() => Response.json(payload({ '49.282700,-123.120700': '1' })))
    assert.equal(r.status, 422)
    assert.deepEqual(r.body.errors, [])
    assert.deepEqual(r.body.missing, [key])
    assert.equal(r.body.diagnostics[0].mapping.noCoordinateId, 1)
    assert.equal(r.body.diagnostics[0].mapping.numericEquivalentKey, 1)
    assert.ok(!JSON.stringify(r.logs).includes(key))
})

test('missing response ID, missing weather and invalid weather fields are distinguished', async () => {
    const points = [[1, 1], [2, 2], [3, 3]]
    const r = await request(() => Response.json(payload({ '1,1': '1', '2,2': '2', '3,3': '3' }, [
        { source: { id: '2' } }, { source: { id: '3' }, weather: [{ current: { temp: null, cap: null } }] },
    ])), points)
    assert.equal(r.status, 422)
    assert.deepEqual(r.body.diagnostics[0].mapping, {
        noCoordinateId: 0, numericEquivalentKey: 0, noResponseId: 1,
        noCurrentWeather: 1, invalidTemperature: 1, invalidCondition: 1,
    })
})

test('300 unique points still use six concurrent batches of 50; partial success remains 200', async () => {
    const points = Array.from({ length: 300 }, (_, index) => [index / 10, 0])
    let active = 0, peak = 0
    const r = await request(async url => {
        active++
        peak = Math.max(active, peak)
        const coordinates = url.searchParams.get('latLongList').split('|')
        assert.equal(coordinates.length, 50)
        await new Promise(resolve => setTimeout(resolve, 5))
        active--
        if (coordinates[0] === '0,0') return Response.json(payload({ '0,0': '1' }))
        return new Response('rate limit', { status: 429 })
    }, points)
    assert.equal(peak, 6)
    assert.equal(r.calls.length, 6)
    assert.equal(r.status, 200)
    assert.equal(r.body.returned, 1)
    assert.equal(r.body.missing.length, 299)
    assert.equal(r.body.diagnostics.length, 6)
})

test('deduplication and validation remain unchanged', async () => {
    const r = await request(() => Response.json(payload()), [point, point])
    assert.equal(r.body.requested, 2)
    assert.equal(r.body.unique, 1)
    assert.equal(r.body.msnRequests, 1)
    const invalid = await request(() => { throw new Error('unexpected fetch') }, [[100, 0]])
    assert.equal(invalid.status, 400)
    assert.equal(invalid.calls.length, 0)
    const get = await request(() => { throw new Error('unexpected fetch') }, [], { method: 'GET', body: undefined })
    assert.equal(get.status, 405)
    assert.equal(get.calls.length, 0)
})
