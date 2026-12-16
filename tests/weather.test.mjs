import test from 'node:test'
import assert from 'node:assert/strict'
import { onRequest } from '../functions/api/weather.js'
import { scan } from '../src/components/projects/weather2geo/scan.mjs'

const endpoint = 'https://example.org/api/weather'
const post = (body) => onRequest({
    request: new Request(endpoint, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body,
    }),
})

test('the browser calls Pages without credentials and only MSN receives the key', async t => {
    let key
    const upstream = t.mock.method(globalThis, 'fetch', async url => {
        key = url.searchParams.get('apikey')
        assert.ok(key)
        const points = url.searchParams.get('latLongList').split('|')
        assert.ok(points.length <= 50)
        return Response.json({
            latLongIdMap: Object.fromEntries(points.map((p, id) => [p, id])),
            responses: points.map((_, id) => ({
                source: { id }, weather: [{ current: { temp: 0, cap: 'Clear' } }],
            })),
        })
    })
    const send = async (path, init) => {
        assert.equal(path, '/api/weather')
        const request = new Request(new URL(path, endpoint), init)
        assert.equal(request.headers.has('Authorization'), false)
        const response = await onRequest({ request })
        assert.ok(!(await response.clone().text()).includes(key))
        return response
    }
    const cities = Array.from({ length: 51 }, (_, i) => [i, '', '', 0, i, 0])
    const result = await scan(cities, new Map(), new AbortController().signal, () => {}, send)
    assert.equal(result.done, 51)
    assert.equal(upstream.mock.callCount(), 2)
})

test('invalid requests fail before contacting MSN', async t => {
    const upstream = t.mock.method(globalThis, 'fetch', () => { throw new Error() })
    assert.equal((await post('{}')).status, 400)
    assert.equal((await post('{')).status, 400)
    assert.equal((await post(' '.repeat(32769))).status, 413)
    assert.equal((await post('{"points":[[91,0]]}')).status, 400)
    assert.equal((await post(JSON.stringify({ points: Array(301).fill([0, 0]) }))).status, 400)
    assert.equal(upstream.mock.callCount(), 0)
})

test('duplicates are collapsed and MSN rate limits are reported', async t => {
    t.mock.method(globalThis, 'fetch', async () => new Response(null, {
        status: 429, headers: { 'Retry-After': '60' },
    }))
    const response = await post('{"points":[[0,0],[0,0]]}')
    assert.equal(response.status, 429)
    const data = await response.json()
    assert.deepEqual(data.missing, ['0,0'])
    assert.equal(data.errors[0].retryAfter, '60')
})
