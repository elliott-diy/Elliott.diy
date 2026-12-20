import { drawCities, drawGeography, loadGeography } from './geography.mjs'

const MAX_ZOOM = 80
// Equirectangular coordinates matching the existing Natural Earth dot map.
export function project(city) { return [(city[5] + 180) / 360, (86 - city[4]) / 150] }
export function createMap(root, life, cities, select) {
  const $ = s => root.querySelector(s)
  const layer = $('[data-map-layer]'), canvas = $('canvas'), pins = $('[data-pins]'), caption = $('[data-caption]')
  const ctx = canvas.getContext('2d')
  const controls = $('.w-map-controls')
  let geography, requested = false
  let zoom = 1, x = 0, y = 0, groups = [], first = 0, end = 0, selected = -1
  let pointers = new Map(), drag = null, moved = false
  let w = root.clientWidth, h = root.clientHeight
  const size = () => [w, h]
  let frame, settle, cache, animation, targetZoom
  let focusedCity
  const buffer = document.createElement('canvas')
  const base = buffer.getContext('2d')
  function draw() {
    if (!frame && !life.aborted) frame = requestAnimationFrame(paint)
  }
  function invalidate() {
    cache = null
    draw()
  }
  function redrawAfterGesture() {
    clearTimeout(settle)
    settle = setTimeout(invalidate, 130)
  }
  // Reuse an oversized bitmap while dragging or zooming. Rebuild only when
  // the viewport leaves it, changes scale substantially, or comes to rest.
  function background(style, dpr) {
    const pad = Math.ceil(Math.min(w,h) * .42)
    let ratio = cache ? zoom/cache.zoom : 1
    let dx = cache ? (x-cache.x*ratio)*w-pad*ratio : -pad
    let dy = cache ? (y-cache.y*ratio)*h-pad*ratio : -pad
    if (!cache || ratio > 1.8 || dx > 0 || dy > 0 ||
        dx+(w+2*pad)*ratio < w || dy+(h+2*pad)*ratio < h) {
      buffer.width = Math.ceil((w+2*pad)*dpr)
      buffer.height = Math.ceil((h+2*pad)*dpr)
      base.setTransform(dpr,0,0,dpr,0,0)
      base.translate(pad,pad)
      if (geography) drawGeography(base,geography,w,h,zoom,x,y,style,pad)
      const results = []
      for (let i=0;i<groups.length;i++) {
        const city = groups[i].city
        const [a,b] = screen(city)
        if (a >= -pad && b >= -pad && a <= w+pad && b <= h+pad)
          results.push([city,a,b,i>=first && i<end])
      }
      drawCities(base,cities,results,w,h,zoom,x,y,style,controls,pad)
      cache = {zoom,x,y}
      ratio = 1
      dx = dy = -pad
    }
    ctx.drawImage(buffer,dx,dy,buffer.width*ratio/dpr,buffer.height*ratio/dpr)
  }
  const clamp = () => { x = Math.max(1-zoom, Math.min(0,x)); y = Math.max(1-zoom,Math.min(0,y)) }
  const screen = city => { const [a,b] = project(city), [w,h] = size(); return [(a*zoom+x)*w,(b*zoom+y)*h] }
  const local = e => { const r = root.getBoundingClientRect(); return [e.clientX-r.left-root.clientLeft,e.clientY-r.top-root.clientTop] }
  function paint() {
    frame = null
    if (!w || !h) return
    const detailed = zoom >= 1.5 && ctx
    layer.hidden = !!detailed
    if (!detailed) layer.style.transform = `translate(${x*w}px, ${y*h}px) scale(${zoom})`
    if (detailed && !requested) {
      requested = true
      loadGeography(life).then(data => {
        if (life.aborted) return
        geography = data
        invalidate()
      }).catch(error => {
        if (!life.aborted) console.warn('Using city labels without boundaries', error)
      })
    }
    const dpr = Math.min(2,window.devicePixelRatio || 1)
    if (canvas.width !== Math.round(w*dpr) || canvas.height !== Math.round(h*dpr)) { canvas.width = Math.round(w*dpr); canvas.height = Math.round(h*dpr) }
    if (ctx) {
      ctx.setTransform(dpr,0,0,dpr,0,0); ctx.clearRect(0,0,w,h)
      const style = getComputedStyle(root)
      if (detailed) background(style,dpr)
      ctx.fillStyle = style.getPropertyValue('--match')
      ctx.strokeStyle = style.getPropertyValue('--base')
      ctx.lineWidth = 1.25
      ctx.beginPath()
      for (let i=0; i<groups.length; i++) {
        if(i>=first && i<end) continue
        const [px,py] = screen(groups[i].city)
        if(px<0||px>w||py<0||py>h) continue
        ctx.moveTo(px+4,py); ctx.arc(px,py,4,0,Math.PI*2)
      }
      ctx.fill(); ctx.stroke()
    }
    for (const pin of pins.children) {
      const i=Number(pin.dataset.index), [px,py]=screen(groups[i].city)
      pin.style.transform='translate3d('+px+'px,'+py+'px,0) translate(-50%,-50%)'; pin.hidden=px<0||px>w||py<0||py>h
      pin.classList.toggle('selected',i===selected)
    }
    $('[data-zoom-out]').disabled=zoom<=1; $('[data-zoom-in]').disabled=zoom>=MAX_ZOOM
    root.dataset.zoom=String(zoom)
  }
  function zoomAt(next, px,py) {
    const [w,h]=size(); if (!w||!h) return
    next=Math.max(1,Math.min(MAX_ZOOM,next)); const fx=px/w, fy=py/h
    x=fx-(fx-x)*next/zoom; y=fy-(fy-y)*next/zoom; zoom=next; clamp(); draw(); redrawAfterGesture()
  }
  function cancelZoom() {
    cancelAnimationFrame(animation)
    targetZoom = undefined
  }
  function centerZoom(factor, px=w/2, py=h/2) {
    const start = zoom, time = performance.now()
    const goal = Math.max(1,Math.min(MAX_ZOOM,(targetZoom ?? zoom)*factor))
    cancelZoom()
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return zoomAt(goal,px,py)
    targetZoom = goal
    function tick(now) {
      const t = Math.min(1,Math.max(0,(now-time)/190))
      zoomAt(t===1 ? goal : start*(goal/start)**(1-(1-t)**3),px,py)
      if (t<1) animation = requestAnimationFrame(tick)
      else targetZoom = undefined
    }
    animation = requestAnimationFrame(tick)
  }
  function focusCity(index) {
    const city = groups[index]?.city
    if (!city) return
    cancelZoom()
    focusedCity = city[0]
    highlight(index)
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
    root.scrollIntoView({block:'nearest', behavior:reduced ? 'instant' : 'smooth'})
    const [a,b] = project(city)
    const fromX = (.5-x)/zoom, fromY = (.5-y)/zoom
    const start = zoom, goal = Math.max(48,zoom)
    // Pull back for distant jumps so the intervening geography stays legible.
    const distance = Math.max(Math.abs(a-fromX),Math.abs(b-fromY))
    const wide = Math.max(1,Math.min(start,.65/Math.max(distance,.001)))
    const startTime = performance.now()
    function fly(now) {
      const t = reduced ? 1 : Math.min(1,Math.max(0,(now-startTime)/780))
      const ease = t*t*(3-2*t)
      const pan = 1-(1-ease)**3
      const out = Math.min(1,ease*3)
      zoom = start*(wide/start)**out*(goal/wide)**ease
      x = .5-(fromX+(a-fromX)*pan)*zoom
      y = .5-(fromY+(b-fromY)*pan)*zoom
      clamp()
      if (t<1) {
        draw()
        animation = requestAnimationFrame(fly)
      } else invalidate()
    }
    fly(startTime)
  }
  function clearFocus(){focusedCity=undefined;highlight(-1)}
  function reset(){cancelZoom();clearFocus();zoom=1;x=y=0;invalidate()}
  function fit(){
    cancelZoom()
    clearFocus()
    if(!groups.length){reset();return}
    const coords=groups.map(g=>project(g.city)); let minX=1,maxX=0,minY=1,maxY=0
    for(const [a,b] of coords){minX=Math.min(minX,a);maxX=Math.max(maxX,a);minY=Math.min(minY,b);maxY=Math.max(maxY,b)}
    zoom=Math.max(1,Math.min(MAX_ZOOM,.78/Math.max(.01,maxX-minX,maxY-minY)))
    x=.5-(minX+maxX)/2*zoom;y=.5-(minY+maxY)/2*zoom;clamp();invalidate()
  }
  function highlight(i){
    selected = focusedCity === undefined ? i : groups.findIndex(g => g.city[0] === focusedCity)
    caption.textContent = groups[selected]?.label || ''
    for (const pin of pins.children) {
      const index = Number(pin.dataset.index)
      pin.classList.toggle('selected',index === selected)
      pin.classList.toggle('focused-city',groups[index].city[0] === focusedCity)
    }
  }
  function setGroups(next,start,stop){
    groups=next;first=start;end=Math.min(stop,next.length);selected=-1;caption.textContent='';pins.replaceChildren()
    for(let i=first;i<end;i++){
      const pin=document.createElement('button');pin.type='button';pin.className='w-pin';pin.dataset.index=String(i);pin.setAttribute('aria-label',groups[i].label)
      pin.textContent=String(i+1).padStart(2,'0')
      pin.onpointerenter=()=>highlight(i);pin.onpointerleave=()=>highlight(-1);pin.onfocus=()=>highlight(i);pin.onblur=()=>highlight(-1)
      pin.onclick=()=>select(i);pins.append(pin)
    }
    if (focusedCity !== undefined && !groups.slice(first,end).some(g=>g.city[0]===focusedCity)) {
      cancelZoom()
      focusedCity = undefined
    }
    highlight(-1)
    $('[data-fit]').disabled=!groups.length;invalidate()
  }
  const on=(target,event,fn,options={})=>target.addEventListener(event,fn,{...options,signal:life})
  $('[data-zoom-in]').onclick=()=>centerZoom(1.6);$('[data-zoom-out]').onclick=()=>centerZoom(1/1.6);$('[data-fit]').onclick=fit;$('[data-reset]').onclick=reset
  on(root,'wheel',e=>{
    e.preventDefault()
    cancelZoom()
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? h : 1
    zoomAt(zoom*Math.exp(-e.deltaY*unit*.002),...local(e))
  },{passive:false})
  on(root,'dblclick',e=>{if(!e.target.closest('button'))centerZoom(1.6,...local(e))})
  on(root,'keydown',e=>{
    if(e.target!==root)return
    if(e.key.startsWith('Arrow')) cancelZoom()
    if(e.key==='+'||e.key==='=')centerZoom(1.6);else if(e.key==='-')centerZoom(1/1.6);else if(e.key==='Home')reset();else if(e.key==='ArrowLeft')x+=.12;else if(e.key==='ArrowRight')x-=.12;else if(e.key==='ArrowUp')y+=.12;else if(e.key==='ArrowDown')y-=.12;else return
    e.preventDefault();clamp();draw();redrawAfterGesture()
  })
  const gesture=()=>{
    const a=[...pointers.values()];if(a.length===1)return {px:a[0][0],py:a[0][1],dist:0}
    return {px:(a[0][0]+a[1][0])/2,py:(a[0][1]+a[1][1])/2,dist:Math.hypot(a[0][0]-a[1][0],a[0][1]-a[1][1])}
  }
  on(root,'pointerdown',e=>{
    if(e.target.closest('button')||e.button!==0)return
    cancelZoom()
    if(!pointers.size)moved=false
    pointers.set(e.pointerId,local(e));root.setPointerCapture(e.pointerId);drag=gesture();root.classList.add('dragging')
  })
  on(root,'pointermove',e=>{
    if(!pointers.has(e.pointerId))return
    pointers.set(e.pointerId,local(e));const next=gesture(),[w,h]=size()
    if(Math.hypot(next.px-drag.px,next.py-drag.py)>1||next.dist!==drag.dist)moved=true
    if(drag.dist&&next.dist)zoomAt(zoom*next.dist/drag.dist,drag.px,drag.py)
    x+=(next.px-drag.px)/w;y+=(next.py-drag.py)/h;clamp();drag=next;draw();redrawAfterGesture()
  })
  function finish(e){
    if(!pointers.has(e.pointerId))return
    pointers.delete(e.pointerId)
    if(pointers.size){drag=gesture();return}
    root.classList.remove('dragging');drag=null
    if(e.type!=='pointerup'||moved)return
    const [px,py]=local(e);let nearest=-1,best=12
    for(let i=0;i<groups.length;i++){const [a,b]=screen(groups[i].city),d=Math.hypot(a-px,b-py);if(d<best){best=d;nearest=i}}
    if(nearest>=0)select(nearest)
  }
  on(root,'pointerup',finish);on(root,'pointercancel',finish);on(root,'lostpointercapture',finish)
  const resize=new ResizeObserver(()=>{w=root.clientWidth;h=root.clientHeight;invalidate()});resize.observe(root)
  const theme=new MutationObserver(invalidate);theme.observe(document.documentElement,{attributes:true,attributeFilter:['class']})
  life.addEventListener('abort',()=>{resize.disconnect();theme.disconnect();cancelZoom();cancelAnimationFrame(frame);clearTimeout(settle)},{once:true})
  draw();return {setGroups,highlight,focusCity,reset,fit}
}
