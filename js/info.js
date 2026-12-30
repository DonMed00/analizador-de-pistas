// Lee formato, kbps y etiquetas de las cabeceras del archivo.
const txt = (u, a, b) => { let s = ''; for (let i = a; i < b; i++) s += String.fromCharCode(u[i]); return s; };
const BR = { 1: [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320], 2: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160] };
const RATES = { 3: [44100, 48000, 32000], 2: [22050, 24000, 16000], 0: [11025, 12000, 8000] };

function id3Text(u, a, b) {
  const e = u[a], d = new TextDecoder(e === 1 ? (u[a + 1] === 0xfe ? 'utf-16be' : 'utf-16le') : e === 2 ? 'utf-16be' : e === 3 ? 'utf-8' : 'windows-1252');
  return d.decode(u.subarray(a + 1, b)).replace(/^\ufeff/, '').split('\0')[0].trim();
}
function id3(u, tags) {
  if (txt(u, 0, 3) !== 'ID3') return 0;
  const ss = i => (u[i] & 127) << 21 | (u[i + 1] & 127) << 14 | (u[i + 2] & 127) << 7 | u[i + 3] & 127;
  const ver = u[3], end = Math.min(u.length, 10 + ss(6)), NAMES = { TPE1: 'artist', TIT2: 'title', TCON: 'genre', TBPM: 'bpm', TKEY: 'initialkey', TP1: 'artist', TT2: 'title', TCO: 'genre', TBP: 'bpm', TKE: 'initialkey' };
  const h = ver === 2 ? 6 : 10, il = ver === 2 ? 3 : 4;
  for (let p = 10; p + h < end && u[p];) {
    const id = txt(u, p, p + il), sz = ver === 2 ? u[p + 3] << 16 | u[p + 4] << 8 | u[p + 5] : ver === 4 ? ss(p + 4) : (u[p + 4] << 24 | u[p + 5] << 16 | u[p + 6] << 8 | u[p + 7]) >>> 0;
    if (NAMES[id] && sz > 1 && p + h + sz <= u.length) { try { const t = id3Text(u, p + h, p + h + sz); if (t) tags[NAMES[id]] = t; } catch (_) { } }
    p += h + sz;
  }
  return 10 + ss(6) + (u[5] & 16 ? 10 : 0);
}

function frame(u, i) {
  if (u[i] !== 0xff || (u[i + 1] & 0xe0) !== 0xe0 || (u[i + 1] >> 1 & 3) !== 1) return null;
  const v = u[i + 1] >> 3 & 3, b = u[i + 2] >> 4, r = u[i + 2] >> 2 & 3;
  if (v === 1 || b === 0 || b === 15 || r === 3) return null;
  const kbps = BR[v === 3 ? 1 : 2][b], sr = RATES[v][r], spf = v === 3 ? 1152 : 576;
  return { kbps, sr, spf, ch: u[i + 3] >> 6 === 3 ? 1 : 2, len: Math.floor(spf / 8 * kbps * 1000 / sr) + (u[i + 2] >> 1 & 1) };
}
function mp3(u, info) {
  let i = id3(u, info.tags), f = null;
  for (const lim = Math.min(u.length - 4, i + (1 << 20)); i < lim; i++) {
    f = frame(u, i);
    if (f) { const g = i + f.len < u.length - 4 ? frame(u, i + f.len) : f; if (g && g.sr === f.sr) break; f = null; }
  }
  if (!f) return;
  Object.assign(info, { sample_rate: f.sr, channels: f.ch, kbps: f.kbps, mode: null, length: (u.length - i) * 8 / f.kbps / 1000 });
  let j = -1;
  for (let k = i; k < i + 200; k++) { const t = txt(u, k, k + 4); if (t === 'Xing' || t === 'Info') { j = k; break; } }
  info.lame = { encoder: null, lowpass: null };
  if (j < 0) return;
  const be = p => (u[p] << 24 | u[p + 1] << 16 | u[p + 2] << 8 | u[p + 3]) >>> 0, fl = be(j + 4); let p = j + 8, frames = 0, bytes = 0;
  if (fl & 1) { frames = be(p); p += 4; } if (fl & 2) { bytes = be(p); p += 4; } if (fl & 4) p += 100; if (fl & 8) p += 4;
  const enc = txt(u, p, p + 9).replace(/[^\x20-\x7e]/g, '').trim();
  const vbr = txt(u, j, j + 4) === 'Xing', known = /^(LAME|Lavc|Lavf|L3\.9|GOGO|L)/.test(enc);
  if (known) { const lp = u[p + 10] * 100, m = u[p + 9] & 15; info.lame = { encoder: enc, lowpass: lp >= 5000 && lp <= 24000 ? lp : null }; info.mode = m === 1 || m === 8 ? 'CBR' : m === 2 || m === 9 ? 'ABR' : m >= 3 && m <= 6 ? 'VBR' : vbr ? 'VBR' : 'CBR'; }
  else info.mode = vbr ? 'VBR' : 'CBR';
  if (frames) { info.length = frames * f.spf / f.sr; if (info.mode !== 'CBR') info.kbps = Math.round((bytes || u.length - i) * 8 / info.length / 1000); }
}
function wav(u, info) {
  const d = new DataView(u.buffer, u.byteOffset, u.length); let rate = 0;
  for (let p = 12; p + 8 <= u.length;) {
    const id = txt(u, p, p + 4), sz = d.getUint32(p + 4, true);
    if (id === 'fmt ') { info.channels = d.getUint16(p + 10, true); info.sample_rate = d.getUint32(p + 12, true); rate = d.getUint32(p + 16, true); info.bits = d.getUint16(p + 22, true); info.kbps = Math.round(rate * 8 / 1000); }
    if (id === 'data' && rate) { info.length = Math.min(sz, u.length - p - 8) / rate; if (sz > u.length - p - 8 + 1 && sz < 0xffffff00) info.truncated = true; }
    if ((id === 'id3 ' || id === 'ID3 ') && p + 8 + sz <= u.length) id3(u.subarray(p + 8, p + 8 + sz), info.tags);
    p += 8 + sz + (sz & 1);
  }
}
function flac(u, info) {
  let p = 4 + (txt(u, 0, 3) === 'ID3' ? id3(u, {}) : 0);
  for (let last = 0; !last && p + 4 < u.length;) {
    last = u[p] >> 7; const type = u[p] & 127, sz = u[p + 1] << 16 | u[p + 2] << 8 | u[p + 3], q = p + 4;
    if (type === 0) {
      info.sample_rate = u[q + 10] << 12 | u[q + 11] << 4 | u[q + 12] >> 4; info.channels = (u[q + 12] >> 1 & 7) + 1; info.bits = ((u[q + 12] & 1) << 4 | u[q + 13] >> 4) + 1;
      const n = (u[q + 13] & 15) * 2 ** 32 + ((u[q + 14] << 24 | u[q + 15] << 16 | u[q + 16] << 8 | u[q + 17]) >>> 0);
      if (n) { info.length = n / info.sample_rate; info.kbps = Math.round(u.length * 8 / info.length / 1000); }
    }
    if (type === 4) {
      const d = new DataView(u.buffer, u.byteOffset + q, sz); let o = 4 + d.getUint32(0, true); const n = d.getUint32(o, true); o += 4;
      for (let i = 0; i < n && o + 4 <= sz; i++) { const l = d.getUint32(o, true), s = new TextDecoder().decode(u.subarray(q + o + 4, q + o + 4 + l)), e = s.indexOf('='), k = s.slice(0, e).toLowerCase(); if (['artist', 'title', 'genre', 'bpm', 'initialkey'].includes(k)) info.tags[k] ??= s.slice(e + 1); o += 4 + l; }
    }
    p = q + sz;
  }
}
// AIFF: los navegadores no lo leen, así que se decodifica aquí
export function aiff(u, info) {
  const d = new DataView(u.buffer, u.byteOffset, u.length); let n = 0, pcm = null, comp = 'NONE';
  for (let p = 12; p + 8 <= u.length;) {
    const id = txt(u, p, p + 4), sz = d.getUint32(p + 4), q = p + 8;
    if (id === 'COMM') { info.channels = d.getUint16(q); n = d.getUint32(q + 2); info.bits = d.getUint16(q + 6); const e = (d.getUint16(q + 8) & 0x7fff) - 16383 - 31; info.sample_rate = Math.round(d.getUint32(q + 10) * 2 ** e); if (sz >= 22) comp = txt(u, q + 18, q + 22); }
    if (id === 'SSND') pcm = q + 8 + d.getUint32(q);
    if (id === 'ID3 ' && q + sz <= u.length) id3(u.subarray(q, q + sz), info.tags);
    p = q + sz + (sz & 1);
  }
  info.length = n / info.sample_rate; info.kbps = Math.round(info.sample_rate * info.bits * info.channels / 1000);
  const by = Math.ceil(info.bits / 8), C = info.channels, fl = /^fl32/i.test(comp), le = comp === 'sowt';
  if (!pcm || !(fl || le || comp === 'NONE' || comp === 'twos')) return null;
  n = Math.min(n, Math.floor((u.length - pcm) / (by * C)));
  const chs = Array.from({ length: C }, () => new Float32Array(n));
  for (let i = 0, p = pcm; i < n; i++) for (let c = 0; c < C; c++, p += by)
    chs[c][i] = fl ? d.getFloat32(p) : by === 2 ? d.getInt16(p, le) / 32768 : by === 3 ? (d.getInt16(p) * 256 + u[p + 2]) / 8388608 : by === 4 ? d.getInt32(p) / 2147483648 : d.getInt8(p) / 128;
  return chs;
}
export function fileInfo(name, buf) {
  const u = new Uint8Array(buf), codec = (name.match(/\.(\w+)$/)?.[1] || '').toLowerCase(), info = { codec, kbps: null, mode: null, sample_rate: null, bits: null, channels: null, length: null, tags: {} };
  try {
    if (codec === 'mp3') mp3(u, info); else if (codec === 'wav') wav(u, info); else if (codec === 'flac') flac(u, info); else if (codec === 'aif' || codec === 'aiff') aiffHeader(u, info);
  } catch (e) { console.warn('cabecera', name, e); }
  return info;
}
function aiffHeader(u, info) { const d = new DataView(u.buffer); for (let p = 12; p + 8 <= u.length;) { const sz = d.getUint32(p + 4); if (txt(u, p, p + 4) === 'COMM') { const e = (d.getUint16(p + 16) & 0x7fff) - 16383 - 31; info.length = d.getUint32(p + 10) / (d.getUint32(p + 18) * 2 ** e); return; } p += 8 + sz + (sz & 1); } }
