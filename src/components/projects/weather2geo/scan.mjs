const ENDPOINT = '/api/weather'
export const BATCH = 300
export const pointKey = city => `${city[4]},${city[5]}`

// One sequential API call per 300 distinct coordinates. No automatic retries.
export async function scan(cities, observations, signal, progress, send = fetch) {
  const pending = new Map()
  let done = 0, failures = 0, cached = 0, apiCalls = 0, msnCalls = 0
  for (const city of cities) {
    if (observations.has(city[0])) { cached++; continue }
    const key = pointKey(city)
    if (!pending.has(key)) pending.set(key, [])
    pending.get(key).push(city[0])
  }
  const keys = [...pending.keys()]
  const total = cities.length - cached
  for (let i = 0; i < keys.length; i += BATCH) {
    signal.throwIfAborted()
    const batch = keys.slice(i, i+BATCH)
    let response
    try {
      response = await send(ENDPOINT, {
        method: 'POST', credentials: 'omit', cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({points: batch.map(k => k.split(',').map(Number))}),
        signal: AbortSignal.any([signal, AbortSignal.timeout(30000)])
      })
    } catch (e) {
      signal.throwIfAborted()
      throw new Error('Cannot reach the weather service. Check your connection.')
    }
    apiCalls++
    if (response.status === 429) throw new Error('Weather service is rate limiting requests. Search stopped; completed readings retained.')
    let data
    try { data = await response.json() } catch { throw new Error(`API returned an unreadable response (HTTP ${response.status}).`) }
    if (!Array.isArray(data?.results)) throw new Error(`API failed (HTTP ${response.status}).`)
    msnCalls += Number(data.msnRequests) || 0
    const at = Date.now(), accepted = new Set(), allowed = new Set(batch)
    const updates = []
    for (const v of data.results) {
      if (!allowed.has(v?.point) || accepted.has(v.point) || !Number.isFinite(v.temp) || typeof v.cap !== 'string') continue
      accepted.add(v.point)
      for (const id of pending.get(v.point)) {
        const value = {temp:v.temp, cap:v.cap, at, created:typeof v.created==='string'?v.created:null, sourceId:String(v.id ?? '')}
        observations.set(id,value)
        updates.push([id,value]); done++
      }
    }
    for (const k of batch) if (!accepted.has(k)) failures += pending.get(k).length
    await progress({done, failures, cached, total, apiCalls, msnCalls, updates})
    signal.throwIfAborted()
    if (data.errors?.some(e => /\b429\b/.test(e?.error ?? ''))) throw new Error('MSN is rate limiting requests. Search stopped; completed readings retained.')
    if (!response.ok || (accepted.size === 0 && data.errors?.length)) throw new Error(`Weather API returned no usable readings (HTTP ${response.status}). Completed readings retained.`)
  }
  return {done, failures, cached, apiCalls, msnCalls}
}
