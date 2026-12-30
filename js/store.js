// Guarda en el navegador los resultados y las carpetas elegidas (IndexedDB).
const open = new Promise((ok, no) => { const r = indexedDB.open('analizador', 1); r.onupgradeneeded = () => { r.result.createObjectStore('res'); r.result.createObjectStore('dirs'); }; r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
open.catch(() => { });
const tx = async (s, m, f) => { try { const db = await open; return await new Promise((ok, no) => { const q = f(db.transaction(s, m).objectStore(s)); q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error); }); } catch (_) { return undefined; } };
export const get = (s, k) => tx(s, 'readonly', o => o.get(k));
export const put = (s, k, v) => tx(s, 'readwrite', o => o.put(v, k));
