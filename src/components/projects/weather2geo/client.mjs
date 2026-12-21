import { scan } from './scan.mjs'
import { candidates, localTime, rankMatches } from './search.mjs'
import { loadCache, saveCache, TTL } from './cache.mjs'
import { createMap } from './map.mjs'
import { track } from '../../../scripts/analytics'

const PAGE_SIZE = 5

const count = (n) => n.toLocaleString('en')
const plural = (n, one, many = one + 's') => count(n) + ' ' + (n === 1 ? one : many)
const el = (tag, txt = '', cls = '') => {
  const node = document.createElement(tag)
  node.textContent = txt
  node.className = cls
  return node
}
async function mount(root, life) {
  const $ = (s) => root.querySelector(s)
  const field = (name) => $('[name="' + name + '"]')
  const form = $('form'),
    button = $('button[type=submit]'),
    msg = $('[data-message]')
  const message = (text, error = false) => {
    msg.textContent = text
    msg.classList.toggle('error', error)
  }
  const dataset = await fetch('/w2g/cities.json', { signal: life }).then((r) => r.json())
  if (life.aborted) return
  const observations = await loadCache()
  if (life.aborted) return
  const data = dataset
  const names = new Intl.DisplayNames('en', { type: 'region' })
  const countries = [...new Set(data.cities.map((c) => c[2]))].map((cc) => [cc, names.of(cc) ?? cc])
  countries.sort((a, b) => a[1].localeCompare(b[1]))
  field('country').replaceChildren(
    new Option('Worldwide', ''),
    ...countries.map(([cc, name]) => new Option(name, cc)),
  )
  field('hour').value = String(new Date().getHours()).padStart(2, '0')
  let query,
    scope,
    checked,
    unchecked,
    active,
    snapshot,
    page = 0,
    allPage = 0,
    groups = []
  const map = createMap($('.w-map'), life, data.cities, (index) => {
    page = Math.floor(index / PAGE_SIZE)
    render()
    const row = $('[data-list]').children[index % PAGE_SIZE]
    row?.querySelector('.w-city-link')?.focus({preventScroll: true})
    row?.scrollIntoView({block: 'nearest'})
  })
  function display(temp) {
    const value = query.unit === 'F' ? temp * 1.8 + 32 : temp
    return Number(value.toFixed(1)) + '°' + query.unit
  }
  function refresh() {
    if (active) return
    snapshot = Date.now()
    query = Object.fromEntries(new FormData(form))
    for (const [id, entry] of observations) {
      if (snapshot - entry.at >= TTL) observations.delete(id)
    }
    scope = candidates(data, query, snapshot)
    $('[data-options]').textContent =
      '±' + query.tolerance + '°' + query.unit + ' · ' + query.distance + ' km'
    message('')
    render()
  }
  function row(group, index, interactive = false) {
    const [id, name, cc, z] = group[0]
    const obs = observations.get(id)
    const outer = el('div', '', 'w-row')
    const place = el('div', '', 'w-place')
    const time = localTime(data.zones[z], snapshot) ?? '—'
    const title = el(interactive ? 'button' : 'strong', name + ', ' + cc)
    place.append(
      title,
      el('small', time + ' local'),
    )
    if (group.length > 1) {
      const more = el('details')
      more.append(el('summary', '+ ' + (group.length - 1) + ' nearby'))
      const nearby = el('div', '', 'w-nearby')
      for (const [other, city, country, zone] of group.slice(1)) {
        const value = observations.get(other)
        nearby.append(
          el(
            'small',
            city +
              ', ' +
              country +
              ' · ' +
              localTime(data.zones[zone], snapshot) +
              ' · ' +
              display(value.temp) +
              ' · ' +
              value.cap,
          ),
        )
      }
      more.append(nearby)
      place.append(more)
    }
    const weather = el('div', '', 'w-reading')
    weather.append(el('strong', display(obs.temp)), el('small', obs.cap))
    outer.append(el('span', String(index + 1).padStart(2, '0'), 'w-rank'), place, weather)
    if (interactive) {
      title.type = 'button'
      title.className = 'w-city-link'
      title.setAttribute('aria-label', 'Zoom to ' + title.textContent + ' on the map')
      outer.classList.add('w-match-row')
      outer.onclick = (event) => {
        if (!event.target.closest('details')) map.focusCity(index)
      }
      const highlight = (on) => {
        outer.classList.toggle('selected', on)
        map.highlight(on ? index : -1)
      }
      outer.onpointerenter = () => highlight(true)
      outer.onpointerleave = () => highlight(false)
      title.onfocus = () => highlight(true)
      title.onblur = () => highlight(false)
    }
    return outer
  }
  function render() {
    checked = scope.filter((c) => observations.has(c[0]))
    unchecked = scope.filter((c) => !observations.has(c[0]))
    const results = rankMatches(checked, observations, query)
    groups = results.groups

    $('[data-scope]').textContent = plural(scope.length, 'possible city', 'possible cities')
    button.disabled = !active && !scope.length
    $('[data-label]').textContent = active ? 'Stop'
      : !scope.length || !checked.length ? 'Find cities'
      : unchecked.length ? 'Continue search' : 'View results'
    $('[data-title]').textContent = checked.length ? plural(results.matchCount, 'match', 'matches') : 'Matches'
    $('[data-count]').textContent = active || (checked.length && unchecked.length)
      ? count(checked.length) + ' of ' + count(scope.length) + ' checked' : ''
    const list = $('[data-list]')
    const progress = $('progress')
    progress.hidden = !active
    progress.max = scope.length || 1
    progress.value = checked.length
    const pageCount = Math.max(1, Math.ceil(groups.length / PAGE_SIZE))
    page = Math.min(page, pageCount - 1)
    const first = page * PAGE_SIZE
    list.replaceChildren(...groups.slice(first, first + PAGE_SIZE).map((group, i) => row(group, first + i, true)))
    $('[data-pages]').hidden = pageCount <= 1
    $('[data-prev]').disabled = page === 0
    $('[data-more]').disabled = page >= pageCount - 1
    $('[data-page]').textContent = `${first + 1}–${Math.min(first + PAGE_SIZE, groups.length)} of ${groups.length} groups`
    map.setGroups(groups.map(group => ({city: group[0], label: group[0][1] + ', ' + group[0][2] + ' · ' + display(observations.get(group[0][0]).temp) + ' · ' + plural(group.length, 'city', 'cities')})), first, first + PAGE_SIZE)
    if (!active && !scope.length) {
      list.append(el('p', 'No cities fit these filters.', 'w-empty'))
    } else if (!active && !groups.length && checked.length) {
      list.append(el('p', 'Try a wider tolerance or clear the condition.', 'w-empty'))
    }
    $('.w-checked').hidden = !checked.length
    $('[data-checked]').textContent = 'All checked cities (' + checked.length + ')'
    const allPages = Math.max(1, Math.ceil(checked.length / PAGE_SIZE))
    allPage = Math.min(allPage, allPages - 1)
    const allFirst = allPage * PAGE_SIZE
    $('[data-all]').replaceChildren(...checked.slice(allFirst, allFirst + PAGE_SIZE).map((c, i) => row([c], allFirst + i)))
    $('[data-all-pages]').hidden = allPages <= 1
    $('[data-all-prev]').disabled = allPage === 0
    $('[data-show]').disabled = allPage >= allPages - 1
    $('[data-all-page]').textContent = `${allFirst + 1}–${Math.min(allFirst + PAGE_SIZE, checked.length)} of ${checked.length}`
  }
  $('[data-prev]').onclick = () => { page = Math.max(0, page - 1); render() }
  $('[data-more]').onclick = () => { page++; render() }
  $('[data-all-prev]').onclick = () => { allPage = Math.max(0, allPage - 1); render() }
  $('[data-show]').onclick = () => { allPage++; render() }
  $('fieldset').disabled = false
  refresh()
  let debounce
  form.addEventListener('input', () => {
    clearTimeout(debounce)
    page = allPage = 0
    debounce = setTimeout(refresh, 120)
  })
  let previous = field('unit').value
  field('unit').onchange = () => {
    const toF = field('unit').value === 'F'
    if (field('unit').value === previous) return
    previous = field('unit').value
    for (const name of ['temp', 'tolerance']) {
      const input = field(name)
      if (input.value === '') continue
      const offset = name === 'temp' ? 32 : 0
      input.value = String(
        Number(
          (toF ? Number(input.value) * 1.8 + offset : (Number(input.value) - offset) / 1.8).toFixed(4),
        ),
      )
    }
    refresh()
  }
  form.addEventListener(
    'invalid',
    (event) => {
      if (event.target.closest('details')) $('.w-options').open = true
    },
    true,
  )
  form.onsubmit = async (event) => {
    event.preventDefault()
    clearTimeout(debounce)
    if (active) {
      active.abort()
      return
    }
    refresh()
    if (scope.length) track('weather2geo-search')
    if (!unchecked.length) {
      $('.w-results').scrollIntoView({ block: 'nearest' })
      return
    }
    const remaining = unchecked
    active = new AbortController()
    const signal = AbortSignal.any([active.signal, life])
    $('fieldset').disabled = true
    render()
    try {
      const { failures } = await scan(
        remaining,
        observations,
        signal,
        async ({ updates }) => {
          await saveCache(updates)
          render()
        },
      )
      if (failures) message(plural(failures, 'reading') + ' unavailable. Try again.', true)
    } catch (error) {
      if (signal.aborted) message('Search stopped.')
      else message(error.message, true)
    } finally {
      active = null
      $('fieldset').disabled = false
      render()
    }
  }
  life.addEventListener('abort', () => clearTimeout(debounce), { once: true })
}

class WeatherTwoGeo extends HTMLElement {
  connectedCallback() {
    this.life = new AbortController()
    const { signal } = this.life
    mount(this, signal).catch((error) => {
      if (signal.aborted) return
      console.error('Weather2Geo failed to start', error)
      const message = this.querySelector('[data-message]')
      if (message) message.textContent = 'Unable to start Weather2Geo. Reload the page to retry.'
    })
  }
  disconnectedCallback() {
    this.life.abort()
  }
}
if (!customElements.get('weather-two-geo')) customElements.define('weather-two-geo', WeatherTwoGeo)
