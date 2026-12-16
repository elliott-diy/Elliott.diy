export const TTL = 15 * 60 * 1000
const DB = 'weather2geo-bulk-v1', STORE = 'observations'
let dbPromise
const open = () => dbPromise ??= new Promise((resolve,reject) => {
  if (!globalThis.indexedDB) return reject(new Error('IndexedDB unavailable'))
  const r = indexedDB.open(DB,1)
  r.onupgradeneeded = () => r.result.createObjectStore(STORE)
  r.onsuccess = () => resolve(r.result)
  r.onerror = () => reject(r.error)
  r.onblocked = () => reject(new Error('Cache blocked'))
})
export function isFresh(v, now=Date.now()) {
  return Number.isFinite(v?.temp) && typeof v.cap==='string' && Number.isFinite(v.at) && v.at<=now && now-v.at<TTL
}
export async function loadCache(now=Date.now()) {
  const result = new Map()
  try {
    const db = await open()
    await new Promise((resolve,reject) => {
      const tx = db.transaction(STORE,'readwrite'), cursor=tx.objectStore(STORE).openCursor()
      cursor.onsuccess=()=>{const c=cursor.result;if(!c)return;if(isFresh(c.value,now))result.set(c.key,c.value);else c.delete();c.continue()}
      tx.oncomplete=resolve; tx.onerror=()=>reject(tx.error); tx.onabort=()=>reject(tx.error)
    })
  } catch { /* Browser storage unavailable; use in-memory cache. */ }
  return result
}
export async function saveCache(entries) {
  if (!entries.length) return
  try {
    const db = await open()
    await new Promise((resolve,reject) => {
      const tx=db.transaction(STORE,'readwrite'), store=tx.objectStore(STORE)
      for (const [id,v] of entries) if(isFresh(v)) store.put(v,id)
      tx.oncomplete=resolve; tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error)
    })
  } catch { /* In-memory readings remain available. */ }
}
