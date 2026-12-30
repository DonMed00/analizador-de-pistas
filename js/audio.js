// Decodifica en el navegador y reparte el trabajo entre varios workers.
import { fileInfo, aiff } from './info.js';
import { SR } from './engine.js';
export const THREADS = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1, (navigator.deviceMemory || 8) >= 8 ? 4 : 2));
const MAX_MIN = 25;
const pool = [], wait = new Map(); let seq = 0;
function worker() {
  let w = pool.find(p => !p.busy);
  if (!w && pool.length < THREADS) {
    const k = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
    w = { k, busy: 0 }; pool.push(w);
    k.onmessage = ({ data }) => { w.busy--; const f = wait.get(data.id); wait.delete(data.id); data.error ? f.no(new Error(data.error)) : f.ok(data.r); };
    k.onerror = e => { for (const [i, f] of wait) if (f.w === w) { wait.delete(i); f.no(new Error(e.message || 'Fallo del analizador')); } w.busy = 0; };
  }
  return w || pool.reduce((a, b) => b.busy < a.busy ? b : a);
}
async function decode(name, buf, info) {
  if (/^aiff?$/.test(info.codec)) {
    const c = aiff(new Uint8Array(buf), info); if (!c) return null;
    if (info.sample_rate === SR) return c.slice(0, 2);
    const o = new OfflineAudioContext(Math.min(2, c.length), Math.ceil(c[0].length * SR / info.sample_rate), SR), b = o.createBuffer(Math.min(2, c.length), c[0].length, info.sample_rate), s = o.createBufferSource();
    for (let i = 0; i < b.numberOfChannels; i++) b.copyToChannel(c[i], i); s.buffer = b; s.connect(o.destination); s.start(); return chans(await o.startRendering());
  }
  return chans(await new OfflineAudioContext(2, 1, SR).decodeAudioData(buf));
}
const chans = a => Array.from({ length: Math.min(2, a.numberOfChannels) }, (_, i) => a.getChannelData(i).slice());
export async function analyzeFile(file, mode = 'full', range = [92, 184]) {
  const buf = await file.arrayBuffer(), info = fileInfo(file.name, buf), size = file.size;
  if ((info.length || size / 40000) > MAX_MIN * 60) return { info, level: 'err', flags: ['Demasiado larga'], reason: `Dura más de ${MAX_MIN} minutos: parece un mix y no cabe en la memoria del navegador.`, fp: [], duration: info.length };
  const bad = { info, level: 'err', flags: ['No se pudo leer'], reason: 'No se puede leer este archivo: está dañado o usa un formato que el navegador no admite.', fp: [], duration: info.length };
  const msg = { mode, range, info }; let move;
  if (info.codec === 'mp3') { msg.mp3 = buf; move = [buf]; }
  else {
    try { msg.chs = await decode(file.name, buf, info); } catch (_) { }
    if (!msg.chs?.[0]?.length) return bad;
    move = msg.chs.map(c => c.buffer);
  }
  const w = worker(), id = ++seq; w.busy++;
  const r = await new Promise((ok, no) => { wait.set(id, { ok, no, w }); w.k.postMessage({ id, ...msg }, move); });
  if (!r) return bad;
  const got = r.duration;
  r.info = info;
  if (mode === 'full') {
    if (!info.kbps && r.duration) info.kbps = Math.round(size * 8 / r.duration / 1000);
    if (r.duration < 90) r.flags.push('Fragmento');
    if (info.truncated || (info.length && got < info.length - 3 && got < info.length * 0.97)) { r.flags.push('Archivo incompleto'); r.reason += ' Ojo: el archivo está cortado o dañado, solo se pueden leer ' + Math.floor(got / 60) + ':' + String(Math.floor(got % 60)).padStart(2, '0') + '.'; }
  }
  return r;
}
