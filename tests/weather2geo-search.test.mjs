import { test } from 'node:test'
import assert from 'node:assert/strict'
import { rankMatches } from '../src/components/projects/weather2geo/search.mjs'

const city = (id, lon, lat = 0) => [id, String(id), 'XX', 0, lat, lon]
const query = { unit: 'C', temp: '10', tolerance: '1', condition: 'Clear', fuzzy: false, distance: '0' }
const run = (cities, readings, overrides = {}) =>
  rankMatches(cities, new Map(readings.map(([id, temp, cap]) => [id, { temp, cap }])), { ...query, ...overrides })
const ids = (result) => result.groups.map((group) => group.map((c) => c[0]))

test('temperature ranks exact matches first without changing strict filters', () => {
  const cities = [city(1, 0), city(2, 5), city(3, 10), city(4, 15)]
  const readings = [[1, 11, 'Clear'], [2, 10, 'Clear'], [3, 12, 'Clear'], [4, 10, 'Sunny']]
  const celsius = run(cities, readings)
  assert.deepEqual(ids(celsius), [[2], [1]])
  assert.equal(celsius.matchCount, 2)
  assert.deepEqual(run(cities, readings, { unit: 'F', temp: '50', tolerance: '1.8' }), celsius)
  assert.deepEqual(ids(run(cities, readings, { fuzzy: true })), [[2], [4], [1]])
  assert.deepEqual(ids(run(cities, readings, { temp: '', condition: '' })), [[1], [2], [3], [4]])
  assert.equal(run(cities, readings, { temp: '100' }).matchCount, 0)
})

test('normalization keeps two weaker nearby matches below one exact match', () => {
  const cities = [city(1, 0), city(2, 0.05), city(3, 5)]
  const readings = [[1, 10, 'Mostly sunny'], [2, 10, 'Mostly sunny'], [3, 10, 'Clear']]
  const result = run(cities, readings, { fuzzy: true, distance: '15' })
  assert.equal(result.matchCount, 3)
  assert.equal(result.groups[0][0][0], 3)
  assert.equal(result.groups[1].length, 2)
})

test('representative is a matching member nearest the spherical center across the antimeridian', () => {
  const cities = [city(1, 179.8), city(2, 179.95), city(3, -179.9)]
  const readings = cities.map((c) => [c[0], 10, 'Clear'])
  const result = run(cities, readings, { distance: '20' })
  assert.deepEqual(ids(result), [[2, 1, 3]])
  assert.deepEqual(cities.map((c) => c[0]), [1, 2, 3])
})

test('centering prefers a closer temperature match if the cluster has two members', () => {
  const cities = [city(1, 0), city(2, 0.1)]
  const result = run(cities, [[1, 11, 'Clear'], [2, 10, 'Clear']], { distance: '15' })
  assert.deepEqual(ids(result), [[2, 1]])
})

test('equally central members preserve city order', () => {
  const cities = [city(1, 179.95, 45), city(2, -179.95, 45)]
  assert.deepEqual(ids(run(cities, [[1, 10, 'Clear'], [2, 10, 'Clear']], { distance: '15' })), [[1, 2]])
})

test('diversity preserves the first result, promotes distant regions, and retains every group', () => {
  const cities = [city(1, 0), city(2, 0.1), city(3, 5), city(4, 10), city(5, 15), city(6, 20), city(7, 25)]
  const readings = cities.map((c) => [c[0], c[0] === 7 ? 12 : 10, 'Clear'])
  const result = run(cities, readings, { tolerance: '2' })
  assert.deepEqual(ids(result), [[1], [3], [4], [5], [6], [2], [7]])
  assert.equal(result.matchCount, 7)
})

test('diversity penalty does not compound for cities near multiple selected groups', () => {
  const cities = [city(1, 0), city(2, 0.2), city(3, 0.4), city(4, 10)]
  const result = run(cities, [[1, 10, 'Clear'], [2, 10, 'Clear'], [3, 10, 'Clear'], [4, 14, 'Clear']], { tolerance: '4' })
  assert.deepEqual(ids(result), [[1], [2], [3], [4]])
})
