// Natural Earth 1:50m land, lakes and national boundaries, in hundredths of
// a degree from the map's top left (180° W, 86° N). Each path has a bounding box.
export async function loadGeography(signal) {
  const response = await fetch('/w2g/geography.json', { signal })
  if (!response.ok) throw new Error('Map data unavailable')
  return response.json()
}

export function drawGeography(ctx, data, w, h, zoom, x, y, style, pad) {
  const sx = w * zoom / 36000, sy = h * zoom / 15000
  ctx.save()
  ctx.translate(x * w, y * h)
  ctx.scale(sx, sy)
  ctx.lineJoin = 'round'
  ctx.lineWidth = 0.85 / sx
  ctx.strokeStyle = style.getPropertyValue('--land')
  for (const layer of ['land', 'borders', 'lakes']) {
    ctx.fillStyle = style.getPropertyValue(layer === 'land' ? '--map-land' : '--water')
    if (layer === 'borders') ctx.setLineDash([3 / sx, 2 / sx])
    else ctx.setLineDash([])
    for (const shape of data[layer]) {
      const [left, top, right, bottom] = shape
      if (right*sx < -x*w-pad || left*sx > (1-x)*w+pad || bottom*sy < -y*h-pad || top*sy > (1-y)*h+pad) continue
      if ((right-left)*sx < 1 && (bottom-top)*sy < 1) continue
      if (typeof shape[4] === 'string') shape[4] = new Path2D(shape[4])
      if (layer !== 'borders') ctx.fill(shape[4], 'evenodd')
      ctx.stroke(shape[4])
    }
  }
  ctx.restore()
}

// Work in viewport pixels, with a margin for panning the cached map.
export function drawCities(ctx, cities, results, w, h, zoom, x, y, style, controls, pad) {
  const occupied = [[controls.offsetLeft - 5, 0, w, controls.offsetHeight + controls.offsetTop + 5]]
  const collides = (l,t,r,b) => occupied.some(([a,c,d,e]) => l < d && r > a && t < e && b > c)
  const visible = (a,b) => a > -pad && b > -pad && a < w+pad && b < h+pad
  ctx.save()
  ctx.textBaseline = 'middle'
  ctx.lineJoin = 'round'
  ctx.strokeStyle = style.getPropertyValue('--water')
  ctx.lineWidth = 3.5
  const write = (text, left, top) => {
    ctx.strokeText(text, left, top)
    ctx.fillText(text, left, top)
  }

  // Prioritize numbered pins and their names. Only matches get markers.
  ctx.font = 'bold 12px system-ui'
  ctx.fillStyle = style.getPropertyValue('--match-text')
  const matches = new Set()
  for (const [city,a,b,primary] of results) {
    matches.add(city[0])
    const r = primary ? 16 : 6
    occupied.push([a-r,b-r,a+r,b+r])
  }
  for (const [city,a,b,primary] of results) {
    if (!primary || b < 10 || b > h-10) continue
    const width = ctx.measureText(city[1]).width
    for (const left of [a + 20, a - 20 - width]) {
      if (left < 4 || left+width > w-4 || collides(left-3,b-11,left+width+3,b+11)) continue
      occupied.push([left-6,b-12,left+width+6,b+12])
      write(city[1],left,b)
      break
    }
  }
  ctx.font = '500 11px system-ui'
  ctx.fillStyle = style.getPropertyValue('--map-text')
  const limit = Math.min(cities.length, Math.round(19 * zoom * zoom))
  for (let i=0; i<limit; i++) {
    const city = cities[i]
    const a = ((city[5]+180)/360*zoom+x)*w
    if (a < -pad || a > w+pad) continue
    const b = ((86-city[4])/150*zoom+y)*h
    if (!visible(a,b) || matches.has(city[0]) || collides(a-8,b-10,a+8,b+10)) continue
    const half = ctx.measureText(city[1]).width / 2
    // Keep the overscan for dragging, but avoid partial names at rest.
    if (a+half >= 0 && a-half <= w && b+7 >= 0 && b-7 <= h &&
        (a-half < 5 || a+half > w-5 || b < 10 || b > h-10)) continue
    if (collides(a-half-8,b-12,a+half+8,b+12)) continue
    occupied.push([a-half-6,b-10,a+half+6,b+10])
    write(city[1],a-half,b)
  }
  ctx.restore()
}
