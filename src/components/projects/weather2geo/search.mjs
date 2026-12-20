const normalize = (s) => s.trim().toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')
const clocks = new Map()
export function localTime(zone, at) {
  try {
    if (!clocks.has(zone))
      clocks.set(
        zone,
        new Intl.DateTimeFormat('en-GB', {
          timeZone: zone,
          hour: '2-digit',
          minute: '2-digit',
          hourCycle: 'h23',
        }),
      )
    return clocks.get(zone).format(at)
  } catch {
    return null
  }
}

export function candidates(data, { country, hour, city, minute = '' }, at) {
  const times = data.zones.map((z) => localTime(z, at))
  if (!/^(?:[01]\d|2[0-3])$/.test(hour ?? '')) return []
  const needle = normalize(city)
  return data.cities.filter(
    ([, name, cc, z]) =>
      (!country || cc === country) &&
      times[z]?.slice(0, 2) === hour &&
      (minute === '' || times[z]?.slice(3,5) === String(minute).padStart(2,'0')) &&
      (!needle || normalize(name).includes(needle)),
  )
}

const pairKey = (a, b) => a < b ? `${a}|${b}` : `${b}|${a}`

const similar = new Set([
  ['clear', 'sunny'],
  ['mostly clear', 'mostly sunny'],
  ['partly cloudy', 'partly sunny'],
  ['cloudy', 'overcast'],
  ['drizzle', 'light rain'],
  ['light rain', 'light rain showers'],
  ['rain', 'rain showers'],
  ['heavy rain', 'heavy rain showers'],
  ['light snow', 'light snow showers'],
  ['snow', 'snow showers'],
  ['heavy snow', 'heavy snow showers'],
  ['light rain and snow', 'light rain and snow showers'],
  ['rain and snow', 'rain and snow showers'],
  ['fog', 'mist'],
  ['thunderstorms', 'thundershowers'],
].map(([a, b]) => pairKey(a, b)))

const adjacent = new Set([
  ['light rain', 'rain'],
  ['light rain showers', 'rain showers'],
  ['rain', 'heavy rain'],
  ['rain showers', 'heavy rain showers'],
  ['light snow', 'snow'],
  ['light snow showers', 'snow showers'],
  ['snow', 'heavy snow'],
  ['snow showers', 'heavy snow showers'],
  ['light rain and snow', 'rain and snow'],
  ['thunderstorms', 'heavy rain'],
  ['thunderstorms', 'rain showers'],
].map(([a, b]) => pairKey(a, b)))

const cloudCoverage = new Map([
  ['clear', 'sunny'],
  ['mostly clear', 'mostly sunny'],
  ['partly cloudy', 'partly sunny'],
  ['mostly cloudy'],
  ['cloudy', 'overcast'],
].flatMap((group, index) => group.map((condition) => [condition, index])))

const WIND = '/wind'

function conditionWeight(observed, requested, fuzzy = false) {
  const target = requested.trim().toLowerCase()
  if (!target) return 1
  const actual = observed.trim().toLowerCase()
  if (actual === target) return 1
  if (!fuzzy) return 0

  const actualWind = actual.endsWith(WIND)
  const targetWind = target.endsWith(WIND)
  const a = actualWind ? actual.slice(0, -WIND.length) : actual
  const b = targetWind ? target.slice(0, -WIND.length) : target
  if (!a || !b) return 0
  const modifier = actualWind === targetWind ? 1 : 0.75

  if (a === b) return modifier
  const pair = pairKey(a, b)
  if (similar.has(pair)) return 0.85 * modifier
  if (adjacent.has(pair) || Math.abs(cloudCoverage.get(a) - cloudCoverage.get(b)) === 1) {
    return 0.60 * modifier
  }
  return 0
}

function matchWeight({ temp, cap }, query) {
  const value = query.unit === 'F' ? temp * 1.8 + 32 : temp
  const temperatureMatches = query.temp === '' || Math.abs(value - Number(query.temp)) <= Number(query.tolerance) + 1e-9
  return temperatureMatches ? conditionWeight(cap, query.condition, query.fuzzy) : 0
}

export function rankMatches(cities, observations, query) {
  const hits = []
  const weights = new Map()
  for (const city of cities) {
    const weight = matchWeight(observations.get(city[0]), query)
    if (!weight) continue
    hits.push(city)
    // Four decimal places cover every weight after applying the wind modifier.
    if (query.fuzzy) weights.set(city[0], Math.round(weight * 10_000))
  }

  const groups = cluster(hits, Number(query.distance))
  if (weights.size) {
    const scores = new Map(groups.map((group) => [
      group,
      group.reduce((sum, city) => sum + weights.get(city[0]), 0),
    ]))
    groups.sort((a, b) => scores.get(b) - scores.get(a))
  }
  return { groups, matchCount: hits.length }
}

export function distance(a, b) {
  const rad = Math.PI / 180
  const x =
    Math.sin(((a[4] - b[4]) * rad) / 2) ** 2 +
    Math.cos(a[4] * rad) * Math.cos(b[4] * rad) * Math.sin(((a[5] - b[5]) * rad) / 2) ** 2
  return 12742 * Math.asin(Math.sqrt(Math.min(1, x)))
}

// Spatial hash in Earth-centred Cartesian kilometres. Chord distance never
// exceeds arc distance, so all possible neighbours are in the 27 adjacent
// buckets, including near the poles or on opposite sides of the date line.
export function cluster(cities, km) {
  if (!km) return cities.map((c) => [c])
  const parent = cities.map((_, i) => i),
    buckets = new Map(),
    groups = new Map()
  function root(i) {
    while (i !== parent[i]) {
      parent[i] = parent[parent[i]]
      i = parent[i]
    }
    return i
  }
  const scale = 6371 / km,
    rad = Math.PI / 180
  // Integer km >= 1 gives each index a range of [-6371,6371].
  const key = (x, y, z) => (km >= 1 ? (x * 16384 + y) * 16384 + z : [x, y, z].join(','))
  for (const [i, city] of cities.entries()) {
    const lat = city[4] * rad,
      lon = city[5] * rad
    const a = scale * Math.cos(lat)
    const x = Math.floor(a * Math.cos(lon)),
      y = Math.floor(a * Math.sin(lon)),
      z = Math.floor(scale * Math.sin(lat))
    for (let xx = x - 1; xx <= x + 1; xx++)
      for (let yy = y - 1; yy <= y + 1; yy++)
        for (let zz = z - 1; zz <= z + 1; zz++) {
          const bucket = buckets.get(key(xx, yy, zz))
          if (!bucket) continue
          for (const j of bucket) {
            const left = root(i),
              right = root(j)
            if (left !== right && distance(city, cities[j]) <= km) parent[left] = right
          }
        }
    const k = key(x, y, z)
    if (!buckets.has(k)) buckets.set(k, [])
    buckets.get(k).push(i)
  }
  for (const [i, city] of cities.entries()) {
    const group = root(i)
    if (!groups.has(group)) groups.set(group, [])
    groups.get(group).push(city)
  }
  return [...groups.values()].sort((a, b) => b.length - a.length)
}
