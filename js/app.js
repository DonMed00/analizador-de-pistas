import { ENGINE_VERSION, fpCompare } from './engine.js';
import { analyzeFile, THREADS } from './audio.js';
import * as F from './files.js';
import * as S from './store.js';
import { t, lang, setLang, collect } from './i18n.js';

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ls = { get: (k, d) => { try { return localStorage.getItem(k) ?? d; } catch (_) { return d; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch (_) { } } };
const LV = { good: { t: 'Buena', c: 'var(--good)', i: 0 }, warn: { t: 'Casi', c: 'var(--warn)', i: 1 }, ser: { t: 'Regular', c: 'var(--ser)', i: 2 }, bad: { t: 'Mala', c: 'var(--bad)', i: 3 }, err: { t: 'Error', c: 'var(--mut)', i: 4 } };
const fx = (v, d = 1) => v == null || !isFinite(v) ? '–' : lang === 'es' ? Number(v).toFixed(d).replace('.', ',') : Number(v).toFixed(d);
const time = s => { if (s == null) return '–'; s = Math.round(s); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const LL = ['wav', 'flac', 'aif', 'aiff'];
const fmt = i => { const c = (i.codec || '').toUpperCase(); return LL.includes(i.codec) ? c + (i.bits ? ` ${i.bits} bit${lang === 'es' ? 's' : ''}` : '') : `${c} ${i.kbps ?? ''}${i.mode === 'VBR' ? ' VBR' : ''}`.trim(); };
function toast(m) { const e = $('#toast'); e.textContent = t(m); e.style.display = 'block'; clearTimeout(toast.h); toast.h = setTimeout(() => e.style.display = 'none', 4500); }
function ask(title, html) { return new Promise(ok => { $('#mt').textContent = t(title); $('#mb').innerHTML = html; $('#modal').classList.add('on'); const end = v => { $('#modal').classList.remove('on'); ok(v); }; $('#myes').onclick = () => end(true); $('#mno').onclick = () => end(false); $('#mno').focus(); }); }

$('#bpmr').value = ls.get('bpm', '92-184'); if (!$('#bpmr').value) $('#bpmr').value = '92-184'; $('#bpmr').onchange = () => ls.set('bpm', $('#bpmr').value);
const range = () => $('#bpmr').value.split('-').map(Number);

/* ---------- pestañas y carpetas ---------- */
function tab(w) { const s = w === 'scan'; $('#t-scan').setAttribute('aria-selected', s); $('#t-cmp').setAttribute('aria-selected', !s); $('#p-scan').hidden = !s; $('#p-cmp').hidden = s; closeDet(); }
$('#t-scan').onclick = () => tab('scan'); $('#t-cmp').onclick = () => tab('cmp');
const dirs = {}; let running = false, stop = false;
function refresh() {
  for (const [k, id] of [['scan', '#s-path'], ['lib', '#c-lib'], ['dl', '#c-dl']]) { $(id).textContent = F.dirName(dirs[k]) || t('Ninguna carpeta elegida'); $(id).classList.toggle('set', !!dirs[k]); }
  $('#s-go').disabled = !dirs.scan || running; $('#c-go').disabled = !(dirs.lib && dirs.dl) || running;
  for (const id of ['#s-pick', '#c-pick-lib', '#c-pick-dl']) $(id).disabled = running || (id !== '#s-pick' && !F.CAN_WRITE);
}
async function pick(k, mode) {
  try { const d = await F.pickDir(k, mode); if (!d) return; dirs[k] = d; if (d.handle) S.put('dirs', k, d.handle); refresh(); }
  catch (e) { if (e.name !== 'AbortError') toast('No se ha podido abrir esa carpeta.'); }
}
$('#s-pick').onclick = () => pick('scan', 'read'); $('#c-pick-lib').onclick = () => pick('lib', 'readwrite'); $('#c-pick-dl').onclick = () => pick('dl', 'readwrite');
$('#c-no').hidden = F.CAN_WRITE;

/* ---------- análisis con caché ---------- */
const mem = new Map();
async function getResult(e, mode, rg) {
  const f = await e.file(), id = `${ENGINE_VERSION}|${f.name}|${f.size}|${f.lastModified}`, kFull = `${id}|${rg}`, kFp = `${id}|fp`;
  let r = await S.get('res', kFull); if (r) return r;
  if (mode === 'fp') { r = await S.get('res', kFp); if (r) return r; }
  r = await analyzeFile(f, mode, rg);
  if (r.level !== 'err') S.put('res', mode === 'full' ? kFull : kFp, mode === 'full' ? r : { fp: r.fp, duration: r.duration });
  return r;
}
async function run(list, fn, bar, label) {
  let i = 0, done = 0; const t0 = Date.now();
  const show = n => { const left = done > 3 ? (Date.now() - t0) / done * (list.length - done) / 1000 : 0; bar(label, done, list.length, n + (left > 20 ? ` · ${t('quedan unos')} ${left > 90 ? Math.round(left / 60) + ' min' : Math.round(left / 10) * 10 + ' s'}${lang === 'es' ? '' : ' left'}` : '')); };
  show('');
  await Promise.all(Array.from({ length: THREADS }, async () => { while (i < list.length && !stop) { const e = list[i++]; let r; try { r = await fn(e); } catch (x) { console.error(e.path, x); r = { info: { codec: '', tags: {} }, level: 'err', flags: ['No se pudo leer'], reason: 'No se ha podido analizar este archivo.', fp: [] }; } done++; show(e.name); e.done?.(r); mem.set(e, r); } }));
}
const row = (e, r) => ({ e, r, path: e.path, name: e.name, dir: e.dir, ...r, cut: r.quality?.cut, flags: [...(r.flags || [])] });
function progress(el) {
  el.style.display = 'grid';
  return (label, d, n, extra) => { el.querySelector('.bar i').style.width = (n ? d / n * 100 : 0) + '%'; el.querySelector('.now').textContent = t(label) + (n ? ` · ${d} ${t('de')} ${n}` : '') + (extra ? ' · ' + extra.replace(/^ · /, '') : ''); el.querySelector('.stop').hidden = !running; };
}
document.querySelectorAll('.stop').forEach(b => b.onclick = () => { stop = true; b.hidden = true; });
async function job(el, fn) {
  if (running) return; const bar = progress(el); running = true; stop = false; refresh(); closeDet();
  try { const msg = await fn(bar); running = false; bar(msg || (stop ? 'Parado' : 'Listo'), 0, 0); if (!stop) el.querySelector('.bar i').style.width = '100%'; }
  catch (e) { running = false; console.error(e); bar('Error: ' + t(String(e.message || e)), 0, 0); }
  refresh();
}
addEventListener('beforeunload', e => { if (running) e.preventDefault(); });

/* ---------- analizar carpeta ---------- */
let rows = [], filter = 'all', sortK = 'lvl', sortD = -1, sel = null, median = null, paintT = 0;
const paint = () => { if (!paintT) paintT = setTimeout(() => { paintT = 0; lowVolume(); renderScan(); }, 250); };
function lowVolume() { const v = rows.map(r => r.lufs).filter(x => x != null).sort((a, b) => a - b); median = v.length ? v[v.length >> 1] : null; for (const r of rows) { r.flags = r.flags.filter(f => f !== 'Volumen bajo'); if (r.lufs != null && r.lufs < median - 4) r.flags.push('Volumen bajo'); } }
$('#s-go').onclick = async () => {
  if (!await F.allow(dirs.scan, 'read')) return toast('Necesito permiso para leer esa carpeta.');
  job($('#s-prog'), async bar => {
    bar('Buscando canciones', 0, 0); const list = await F.listAudio(dirs.scan), rg = range(); if (!list.length) return 'No hay canciones en esa carpeta';
    rows = []; filter = 'all'; $('#s-res').hidden = false; renderScan();
    for (const e of list) e.done = r => { rows.push(row(e, r)); paint(); };
    await run(list, e => getResult(e, 'full', rg), bar, 'Analizando');
    lowVolume(); renderScan(); return `${t(stop ? 'Parado' : 'Listo')} · ${rows.length} ${t('de')} ${list.length}`;
  });
};
const camN = c => c ? parseInt(c) * 2 + (c.endsWith('B') ? 1 : 0) : 999;
const TESTS = { all: () => true, low: r => r.flags.includes('Volumen bajo'), dud: r => r.confidence === 'baja' || r.flags.includes('Posible YouTube') };
const test = k => TESTS[k] || (r => r.level === k);
function renderScan() {
  const it = [['all', 'Pistas'], ['good', 'Buenas'], ['warn', 'Casi'], ['ser', 'Regulares'], ['bad', 'Malas'], ['dud', 'Dudosas'], ['low', 'Volumen bajo']]; if (rows.some(test('err'))) it.push(['err', 'Con error']);
  $('#s-sum').innerHTML = it.map(([k, n]) => `<button data-f="${k}" aria-pressed="${filter === k}"><b style="${LV[k] ? 'color:' + LV[k].c : ''}">${rows.filter(test(k)).length}</b><span>${t(n)}</span></button>`).join('');
  const q = $('#s-q').value.trim().toLowerCase(), key = r => ({ lvl: LV[r.level].i, name: r.name, cut: r.cut, fmt: fmt(r.info), lufs: r.lufs, true_peak: r.true_peak, bpm: r.bpm, camn: camN(r.camelot), duration: r.duration, nflags: r.flags.length })[sortK];
  const v = rows.filter(r => test(filter)(r) && (!q || r.path.toLowerCase().includes(q))).sort((a, b) => { const x = key(a), y = key(b); return (typeof x === 'string' ? sortD * x.localeCompare(y, 'es') : sortD * ((x ?? -1e9) - (y ?? -1e9))) || a.name.localeCompare(b.name, 'es'); });
  document.querySelectorAll('#s-tbl th').forEach(th => th.setAttribute('aria-sort', th.dataset.k === sortK ? (sortD > 0 ? 'ascending' : 'descending') : 'none'));
  $('#s-tbl tbody').innerHTML = v.map(r => {
    const l = LV[r.level]; return `<tr class="click${r === sel ? ' sel' : ''}" data-i="${rows.indexOf(r)}" tabindex="0"><td><span class="st"><i style="background:${l.c}"></i>${t(l.t)}</span>${r.confidence && r.level !== 'good' ? `<span class="conf">${t('confianza')} ${esc(t(r.confidence))}</span>` : ''}</td>
    <td><div class="fn">${esc(r.name)}</div>${r.dir ? `<div class="fd">${esc(r.dir)}</div>` : ''}</td><td class="n">${fx(r.cut)}</td><td>${esc(fmt(r.info))}</td><td class="n">${fx(r.lufs)}</td><td class="n">${fx(r.true_peak)}</td><td class="n">${fx(r.bpm)}</td>
    <td><span class="cam">${esc(r.camelot || '–')}</span> <span class="fd">${esc(r.key || '')}</span></td><td class="n">${time(r.duration)}</td><td>${r.flags.map(f => `<span class="tag">${esc(t(f))}</span>`).join('')}</td></tr>`;
  }).join('');
  $('#s-empty').hidden = v.length > 0 || !rows.length;
}
$('#s-sum').onclick = e => { const b = e.target.closest('button'); if (b) { filter = filter === b.dataset.f ? 'all' : b.dataset.f; renderScan(); } };
$('#s-q').oninput = renderScan;
$('#s-tbl thead').onclick = e => { const k = e.target.closest('th')?.dataset.k; if (!k) return; if (sortK === k) sortD *= -1; else { sortK = k; sortD = k === 'name' || k === 'camn' ? 1 : -1; } renderScan(); };
const openRow = e => { const tr = e.target.closest('tr'); if (tr) openDet(rows[+tr.dataset.i]); };
$('#s-tbl tbody').onclick = openRow; $('#s-tbl tbody').onkeydown = e => { if (e.key === 'Enter') openRow(e); };

/* ---------- detalle ---------- */
let urls = [];
const pairs = a => a.map(([k, v]) => `<span>${t(k)} <b>${v}</b></span>`).join('');
async function openDet(r) {
  sel = r; renderScan(); urls.forEach(URL.revokeObjectURL); urls = [];
  const i = r.info, q = r.quality || {}, l = LV[r.level], tg = i.tags || {}, x = [];
  $('#dt').textContent = r.name; $('#dwhy').textContent = t(r.reason) || '';
  $('#dm').innerHTML = pairs([['Calidad', `<span style="color:${l.c}">${t(l.t)}</span>${r.confidence ? ` (${t('confianza')} ${esc(t(r.confidence))})` : ''}`], ['Corte', fx(q.cut) + ' kHz'], ['Caída', fx(q.drop, 0) + ' dB'], ['Formato', esc(fmt(i))], ['Muestreo', i.sample_rate ? String(i.sample_rate / 1000).replace('.', lang === 'es' ? ',' : '.') + ' kHz' : '–'], ['LUFS', fx(r.lufs)], ['Pico real', fx(r.true_peak) + ' dBTP'], ['BPM', fx(r.bpm)], ['Tonalidad', esc(`${r.camelot || '–'} ${r.key || ''}`)], ['Duración', time(r.duration)]]);
  if (i.lame?.encoder) x.push(['Codificador', esc(i.lame.encoder)]); if (i.lame?.lowpass) x.push(['Filtro LAME', fx(i.lame.lowpass / 1000) + ' kHz']);
  for (const [k, n] of [['artist', 'Artista'], ['title', 'Título'], ['bpm', 'BPM en etiqueta'], ['initialkey', 'Tonalidad en etiqueta'], ['genre', 'Género']]) if (tg[k]) x.push([n, esc(tg[k])]);
  $('#dm2').innerHTML = pairs(x);
  $('#dspec').hidden = !r.png; if (r.png) { const u = URL.createObjectURL(r.png); urls.push(u); $('#dimg').src = u; }
  const c = $('#dcut'); c.style.display = q.cut < 21.5 ? 'block' : 'none'; c.style.top = (1 - q.cut / 22.05) * 100 + '%'; c.querySelector('span').textContent = `${t('Corte')} ${fx(q.cut)} kHz`;
  $('#det').classList.add('on');
  try { const u = URL.createObjectURL(await r.e.file()); if (sel !== r) return URL.revokeObjectURL(u); urls.push(u); $('#daud').src = u; } catch (_) { $('#daud').removeAttribute('src'); }
}
function closeDet() { $('#det').classList.remove('on'); $('#daud').pause(); if (sel) { sel = null; renderScan(); } }
$('#dx').onclick = closeDet;
addEventListener('keydown', e => { if (e.key === 'Escape') $('#modal').classList.contains('on') ? $('#mno').click() : closeDet(); });

/* ---------- comparar descargas ---------- */
let cmp = [], cfilter = 'all';
const VT = { mejor: 'Mejor que la tuya', peor: 'Peor que la tuya', igual: 'Igual', nueva: 'No la tienes', dudosa: '¿Otra versión?', error: 'No se pudo leer' };
const score = r => ({ good: 3, warn: 2, ser: 1, bad: 0, err: -1 }[r.level] + (r.level === 'good' ? 0 : (r.cut || 0) / 100) + (r.level === 'good' && LL.includes(r.info.codec) ? .05 : 0) + (r.confidence === 'baja' && r.level !== 'good' ? .5 : 0));
function judge(c) {
  const d = c.d, m = c.m; c.notes = [];
  if (d.level === 'err') return c.v = 'error'; if (!m) return c.v = 'nueva';
  const dif = d.duration && m.duration && Math.abs(d.duration - m.duration) > 4;
  if (dif) c.notes.push(`Dura distinto (${time(d.duration)} frente a ${time(m.duration)}): puede ser otra versión.`);
  if (d.flags.includes('Posible YouTube')) c.notes.push('Puede venir de YouTube: escúchala antes.');
  if (d.flags.includes('Archivo incompleto')) c.notes.push('La descarga está incompleta.');
  if (c.sim < .6) { c.notes.push('Se parece, pero puede ser otra versión o un remix.'); return c.v = 'dudosa'; }
  const a = score(d), b = score(m); c.v = a > b + .003 ? 'mejor' : a < b - .003 ? 'peor' : 'igual';
  if (c.v === 'mejor' && (dif || d.flags.includes('Archivo incompleto'))) c.v = 'dudosa';
}
$('#c-go').onclick = async () => {
  if (!await F.allow(dirs.lib, 'readwrite') || !await F.allow(dirs.dl, 'readwrite')) return toast('Necesito permiso para leer y cambiar archivos en las dos carpetas.');
  job($('#c-prog'), async bar => {
    bar('Buscando canciones', 0, 0); const rg = range(), L = dirs.lib.handle, D = dirs.dl.handle; let lib, dl;
    if (await L.isSameEntry(D)) { const all = await F.listAudio(dirs.lib); dl = all.filter(e => !e.dir); lib = all.filter(e => e.dir); }
    else { lib = await F.listAudio(dirs.lib, (await L.resolve(D))?.join('/')); dl = await F.listAudio(dirs.dl, (await D.resolve(L))?.join('/')); }
    if (!dl.length) return 'No hay descargas en esa carpeta'; if (!lib.length) return 'No hay canciones en la biblioteca';
    cmp = []; cfilter = 'all'; $('#c-res').hidden = false; renderCmp(); mem.clear();
    await run([...dl, ...lib], e => getResult(e, 'fp', rg), bar, 'Reconociendo canciones'); if (stop) return;
    const best = new Map(dl.map(d => [d, { sim: 0, m: null }]));
    for (let i = 0; i < lib.length; i++) {
      const b = mem.get(lib[i]).fp || [], ix = new Map(); b.forEach((v, j) => { const l = ix.get(v); if (!l) ix.set(v, [j]); else if (l.length < 20) l.push(j); });
      for (const d of dl) { const [sim] = fpCompare(mem.get(d).fp, b, ix), k = best.get(d); if (sim > k.sim) { k.sim = sim; k.m = lib[i]; } }
      if (i % 10 === 0) { bar('Comparando', i, lib.length, ''); await new Promise(r => setTimeout(r)); if (stop) return; }
    }
    for (const k of best.values()) if (k.sim < .35) k.m = null;
    const need = [...new Set([...dl, ...[...best.values()].map(k => k.m).filter(Boolean)])]; need.forEach(e => delete e.done); mem.clear();
    await run(need, e => getResult(e, 'full', rg), bar, 'Analizando la calidad'); if (stop) return;
    const R = new Map(need.map(e => [e, row(e, mem.get(e))])); mem.clear();
    cmp = dl.map(d => { const k = best.get(d), c = { d: R.get(d), m: k.m && R.get(k.m), sim: k.sim }; judge(c); return c; }); renderCmp();
    return `${t('Listo')} · ${t('descargas')}: ${dl.length} · ${t('canciones en la biblioteca')}: ${lib.length}`;
  });
};
const qcell = r => `<span class="st"><i style="background:${LV[r.level].c}"></i>${t(LV[r.level].t)}</span> <span class="fd">${fx(r.cut)} kHz · ${esc(fmt(r.info))}</span>`;
function renderCmp() {
  const it = [['all', 'Descargas'], ['mejor', 'Mejores'], ['igual', 'Iguales'], ['peor', 'Peores'], ['dudosa', '¿Otra versión?'], ['nueva', 'Nuevas']]; if (cmp.some(c => c.v === 'error')) it.push(['error', 'Con error']);
  $('#c-sum').innerHTML = it.map(([k, n]) => `<button data-f="${k}" aria-pressed="${cfilter === k}"><b class="v-${k}">${k === 'all' ? cmp.length : cmp.filter(c => c.v === k).length}</b><span>${t(n)}</span></button>`).join('');
  const v = cmp.filter(c => cfilter === 'all' || c.v === cfilter);
  $('#c-tbl tbody').innerHTML = v.map(c => {
    const i = cmp.indexOf(c), b = (a, n, p) => `<button class="sm${p ? ' pri' : ''}" data-a="${a}" data-i="${i}">${t(n)}</button>`;
    return `<tr><td><b class="v-${c.v}">${t(VT[c.v])}</b>${c.m ? `<span class="conf">${t('parecido')} ${Math.round(c.sim * 100)} %</span>` : ''}</td><td><div class="fn">${esc(c.d.name)}</div>${c.notes.map(n => `<div class="fd">${esc(t(n))}</div>`).join('')}</td><td>${c.m ? `<div class="fn">${esc(c.m.name)}</div><div class="fd">${esc(c.m.dir)}</div>` : '<span class="fd">—</span>'}</td>
    <td>${qcell(c.d)}${c.m ? '<br>→ ' + qcell(c.m) : ''}</td><td><div class="acts">${c.status ? `<span class="done">${esc(t(c.status))}</span>` : (c.m && c.v !== 'error' ? b('rep', 'Sustituir', c.v === 'mejor') : '') + b('del', 'Descartar') + b('see', 'Ver')}</div></td></tr>`;
  }).join('');
  $('#c-empty').hidden = v.length > 0 || !cmp.length;
}
$('#c-sum').onclick = e => { const b = e.target.closest('button'); if (b) { cfilter = cfilter === b.dataset.f ? 'all' : b.dataset.f; renderCmp(); } };
let busy = false;
$('#c-tbl tbody').onclick = async ev => {
  const b = ev.target.closest('button[data-a]'); if (!b || busy || running) return; const c = cmp[+b.dataset.i], d = c.d, m = c.m;
  if (b.dataset.a === 'see') return openDet(d);
  busy = true;
  try {
    if (b.dataset.a === 'rep') {
      const x = n => n.split('.').pop().toLowerCase(), same = x(d.name) === x(m.name), warn = c.v === 'peor' ? 'La descarga parece de peor calidad que la tuya.' : c.v === 'dudosa' ? 'Puede ser otra versión o estar incompleta. Escúchala antes.' : '';
      if (!await ask('¿Sustituir la canción?', `${warn ? `<p style="color:var(--bad)"><b>${t('Ojo:')}</b> ${t(warn)}</p>` : ''}<p>${lang === 'es' ? `<b>${esc(d.name)}</b> ocupará el sitio de <b>${esc(m.name)}</b>. La antigua se guarda en la carpeta «_Sustituidas» de tu biblioteca.` : `<b>${esc(d.name)}</b> will take the place of <b>${esc(m.name)}</b>. The old one is kept in the “_Replaced” folder of your library.`}</p><p>${same ? t('Mantiene el nombre y la carpeta, así que rekordbox la encontrará sola.') : t(`Cambia el formato a ${esc(x(d.name).toUpperCase())}: en rekordbox tendrás que usar «Reubicar».`)}</p>`)) return;
      const { entry, renamed } = await F.replace(dirs.lib.handle, d.e, m.e); c.status = renamed ? 'Sustituida: reubica en rekordbox' : 'Sustituida';
      const now = { ...d, e: entry, name: entry.name, path: entry.path, dir: entry.dir }; d.e = entry;
      for (const o of cmp) if (o !== c && !o.status && o.m?.e === m.e) { o.m = now; judge(o); }
      toast('Sustituida. La antigua está en «_Sustituidas».');
    } else {
      if (!await ask('¿Descartar la descarga?', lang === 'es' ? `<p><b>${esc(d.name)}</b> se mueve a la carpeta «_Descartadas». Tu canción no se toca.</p>` : `<p><b>${esc(d.name)}</b> moves to the “_Discarded” folder. Your track is not touched.</p>`)) return;
      await F.discard(dirs.dl.handle, d.e); c.status = 'Descartada'; toast('Descartada. Está en «_Descartadas».');
    }
  } catch (e) { console.error(e); await ask('No se ha podido completar', `<p>${esc(t(String(e.message || e)))}</p><p>${t('Vuelve a comparar para ver cómo han quedado los archivos.')}</p>`); }
  finally { busy = false; renderCmp(); }
};

/* ---------- CSV ---------- */
function csv(name, a) {
  const sep = lang === 'es' ? ';' : ',', q = v => { v = String(v ?? ''); if (/^[=+@\t]/.test(v)) v = "'" + v; return /[;,"\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v; }, n = v => v === '–' ? '' : v;
  const l = document.createElement('a'); l.href = URL.createObjectURL(new Blob(['\ufeff' + a.map((r, i) => r.map(v => i ? v : t(v)).map(v => q(n(v))).join(sep)).join('\r\n')], { type: 'text/csv' })); l.download = name; l.click(); setTimeout(() => URL.revokeObjectURL(l.href), 5000);
}
$('#s-csv').onclick = () => csv('analisis.csv', [['Calidad', 'Confianza', 'Carpeta', 'Archivo', 'Corte kHz', 'Formato', 'LUFS', 'Pico real dBTP', 'BPM', 'Tonalidad', 'Camelot', 'Duración', 'Avisos', 'Motivo'], ...rows.map(r => [t(LV[r.level].t), t(r.confidence), r.dir, r.name, fx(r.cut), fmt(r.info), fx(r.lufs), fx(r.true_peak), fx(r.bpm), r.key, r.camelot, time(r.duration), r.flags.map(t).join(', '), t(r.reason)])]);
$('#c-csv').onclick = () => csv('comparacion.csv', [['Resultado', 'Descarga', 'Calidad descarga', 'Corte descarga', 'Coincide con', 'Calidad actual', 'Corte actual', 'Parecido %', 'Estado', 'Notas'], ...cmp.map(c => [t(VT[c.v]), c.d.name, t(LV[c.d.level].t), fx(c.d.cut), c.m?.path, c.m && t(LV[c.m.level].t), c.m && fx(c.m.cut), c.m && Math.round(c.sim * 100), t(c.status), c.notes.map(t).join(' ')])]);

/* ---------- arranque ---------- */
let inst; addEventListener('beforeinstallprompt', e => { e.preventDefault(); inst = e; $('#inst').hidden = false; });
$('#inst').onclick = async () => { inst?.prompt(); await inst?.userChoice; $('#inst').hidden = true; };
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => { });
collect(document.body); setLang(lang);
$('#lang').value = lang; $('#lang').onchange = () => { setLang($('#lang').value); const r = sel; refresh(); if (rows.length) renderScan(); if (cmp.length) renderCmp(); if (r) openDet(r); };
tab('scan'); refresh();
if (F.CAN_WRITE) Promise.all(['scan', 'lib', 'dl'].map(async k => { const h = await S.get('dirs', k); if (h && !dirs[k]) dirs[k] = { handle: h }; })).then(refresh);
