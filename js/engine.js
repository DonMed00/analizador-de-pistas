// Motor de análisis. Mismos cálculos que la versión de escritorio (engine.py), en JavaScript.
export const ENGINE_VERSION = 6;
export const SR = 44100;
export const SR_LOW = 11025;
export const LOSSLESS = ['wav', 'flac', 'aif', 'aiff'];

/* ---------- FFT real (radix 2, tamaño potencia de 2) ---------- */
const plans = new Map();
function plan(n) {
  let p = plans.get(n);
  if (p) return p;
  const h = n >> 1, bits = Math.log2(h), rev = new Uint32Array(h);
  for (let i = 0; i < h; i++) { let r = 0; for (let j = 0, x = i; j < bits; j++, x >>= 1) r = (r << 1) | (x & 1); rev[i] = r; }
  const c = new Float64Array(h), s = new Float64Array(h);           // giros de tamaño n
  for (let i = 0; i < h; i++) { c[i] = Math.cos(2 * Math.PI * i / n); s[i] = -Math.sin(2 * Math.PI * i / n); }
  p = { h, rev, c, s, re: new Float64Array(h), im: new Float64Array(h) };
  plans.set(n, p);
  return p;
}
function cfft(p) {                                                    // FFT compleja de tamaño n/2 sobre p.re, p.im
  const { h, re, im, c, s } = p;
  for (let i = 0; i < h; i += 2) {
    const a = re[i], b = im[i], d = re[i + 1], e = im[i + 1];
    re[i] = a + d; im[i] = b + e; re[i + 1] = a - d; im[i + 1] = b - e;
  }
  for (let size = 4; size <= h; size <<= 1) {
    const half = size >> 1, step = 2 * h / size;
    for (let j = 0, k = 0; j < half; j++, k += step) {
      const wr = c[k], wi = s[k];
      for (let i = j; i < h; i += size) {
        const l = i + half, xr = re[l] * wr - im[l] * wi, xi = re[l] * wi + im[l] * wr;
        re[l] = re[i] - xr; im[l] = im[i] - xi; re[i] += xr; im[i] += xi;
      }
    }
  }
}
// out[k] = |X[k]|² para k = 0..n/2
function rfftPower(x, off, len, win, n, out) {
  const p = plan(n), { h, rev, re, im, c, s } = p;
  for (let i = 0; i < h; i++) {
    const a = 2 * i, b = a + 1, r = rev[i];
    re[r] = a < len ? x[off + a] * (win ? win[a] : 1) : 0;
    im[r] = b < len ? x[off + b] * (win ? win[b] : 1) : 0;
  }
  cfft(p);
  out[0] = (re[0] + im[0]) ** 2; out[h] = (re[0] - im[0]) ** 2;
  for (let k = 1; k < h; k++) {
    const m = h - k, ar = (re[k] + re[m]) / 2, ai = (im[k] - im[m]) / 2, br = (im[k] + im[m]) / 2, bi = (re[m] - re[k]) / 2;
    const xr = ar + br * c[k] - bi * s[k], xi = ai + br * s[k] + bi * c[k];
    out[k] = xr * xr + xi * xi;
  }
}
const wins = new Map();
function hann(n) {
  let w = wins.get(n);
  if (!w) { w = new Float64Array(n); for (let i = 0; i < n; i++) w[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (n - 1)); wins.set(n, w); }
  return w;
}

/* ---------- utilidades numéricas ---------- */
const sum = a => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i]; return s; };
const mean = a => sum(a) / a.length;
function std(a) { const m = mean(a); let s = 0; for (let i = 0; i < a.length; i++) s += (a[i] - m) ** 2; return Math.sqrt(s / a.length); }
const sorted = a => Float64Array.from(a).sort();
function pct(s, p) { const k = (s.length - 1) * p / 100, i = Math.floor(k), f = k - i; return i + 1 < s.length ? s[i] * (1 - f) + s[i + 1] * f : s[i]; }
function argmax(a) { let b = 0; for (let i = 1; i < a.length; i++) if (a[i] > a[b]) b = i; return b; }
const round = (v, d) => { const m = 10 ** d; return Math.round(v * m) / m; };
function smooth(v, k) {
  if (k <= 1) return v;
  const n = v.length, c = new Float64Array(n + 1), m = n - k + 1, pad = k >> 1, out = new Float64Array(n);
  for (let i = 0; i < n; i++) c[i + 1] = c[i] + v[i];
  const at = i => (c[i + k] - c[i]) / k;
  for (let i = 0; i < n; i++) out[i] = at(Math.min(m - 1, Math.max(0, i - pad)));
  return out;
}

/* ---------- mezcla a mono y paso a 11025 Hz ---------- */
export function toMono(chs) {
  if (chs.length === 1) return chs[0];
  const n = chs[0].length, o = new Float32Array(n), a = chs[0], b = chs[1];
  for (let i = 0; i < n; i++) o[i] = (a[i] + b[i]) / 2;
  return o;
}
let decim = null;
export function decimate4(x) {
  if (!decim) {                                                       // paso bajo sinc con ventana de Kaiser
    const T = 160, fc = 0.97 * 5512.5 / SR, beta = 9, i0 = v => { let s = 1, t = 1; for (let k = 1; k < 40; k++) { t *= (v / (2 * k)) ** 2; s += t; } return s; };
    const h = new Float64Array(2 * T + 1); let g = 0;
    for (let i = -T / 2; i <= T / 2; i++) {
      const s = i === 0 ? 2 * fc : Math.sin(2 * Math.PI * fc * i) / (Math.PI * i);
      g += h[i + T / 2] = s * i0(beta * Math.sqrt(1 - (2 * i / T) ** 2)) / i0(beta);
    }
    decim = { h: h.slice(0, T + 1).map(v => v / g), half: T / 2 };
  }
  const { h, half } = decim, n = x.length, o = new Float32Array(Math.ceil(n / 4));
  for (let k = 0; k < o.length; k++) {
    const c = 4 * k; let s = x[c] * h[half];
    if (c >= half && c + half < n) for (let j = 1; j <= half; j++) s += (x[c - j] + x[c + j]) * h[half + j];
    else for (let j = 1; j <= half; j++) s += ((c - j >= 0 ? x[c - j] : 0) + (c + j < n ? x[c + j] : 0)) * h[half + j];
    o[k] = s;
  }
  return o;
}

// Cambio de frecuencia de muestreo (sinc con ventana de Kaiser), p. ej. 48000 -> 44100
export function resample(x, from, to) {
  if (from === to) return x;
  const r = from / to, fc = Math.min(1, to / from) * 0.97, H = Math.ceil(32 / fc), P = 512, beta = 9, i0 = v => { let s = 1, t = 1; for (let k = 1; k < 40; k++) { t *= (v / (2 * k)) ** 2; s += t; } return s; };
  const tab = new Float64Array(H * P + 2), z = i0(beta);
  for (let i = 0; i <= H * P; i++) { const t = i / P; tab[i] = (t ? Math.sin(Math.PI * fc * t) / (Math.PI * t) : fc) * i0(beta * Math.sqrt(1 - (t / H) ** 2)) / z; }
  const n = Math.floor(x.length / r), o = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const c = i * r, a = Math.max(0, Math.ceil(c - H)), b = Math.min(x.length - 1, Math.floor(c + H)); let s = 0;
    for (let k = a; k <= b; k++) { const p = Math.abs(k - c) * P, j = p | 0, f = p - j; s += x[k] * (tab[j] * (1 - f) + tab[j + 1] * f); }
    o[i] = s;
  }
  return o;
}

/* ---------- calidad ---------- */
export function quality(x) {
  const n = 8192, N = x.length, B = n / 2 + 1;
  if (N < n * 8) return null;
  const nfr = Math.min(300, Math.floor((N - n) / (n / 2))), w = hann(n), hz = SR / n, pw = new Float64Array(B);
  const mags = [], e = [];
  for (let i = 0; i < nfr; i++) {
    rfftPower(x, Math.floor(i * (N - n) / (nfr - 1)), n, w, n, pw);
    let s = 0; const m = new Float32Array(B);
    for (let k = 0; k < B; k++) { const f = k * hz; if (f > 200 && f < 8000) s += pw[k]; m[k] = Math.sqrt(pw[k]); }
    e.push(s); mags.push(m);
  }
  const p35 = pct(sorted(e), 35);
  let keep = e.map(v => v >= p35);
  if (keep.filter(Boolean).length < 8) keep = keep.map(() => true);
  const avg = new Float64Array(B); let cnt = 0;
  mags.forEach((m, i) => { if (keep[i]) { cnt++; for (let k = 0; k < B; k++) avg[k] += m[k]; } });
  for (let k = 0; k < B; k++) avg[k] = 20 * Math.log10(avg[k] / cnt + 1e-12);
  const s = smooth(avg, 9), mid = [];
  for (let k = 0; k < B; k++) if (k * hz > 3000 && k * hz < 10000) mid.push(s[k]);
  const ref = pct(sorted(mid), 50), th = ref - 35, K = Math.floor(300 / hz), lo = Math.floor(10000 / hz);
  let ci = 0;
  for (let i = B - 1; i > lo; i--) {
    if (!(s[i] > th)) continue;
    const a = Math.max(lo, i - K); let c = 0;
    for (let j = a; j < i; j++) if (s[j] > th) c++;
    if (i > a && c / (i - a) > 0.8) { ci = i; break; }
  }
  const cut = ci ? ci * hz / 1000 : 10;
  const mdb = (a, b) => { let t = 0, c = 0; for (let k = 0; k < B; k++) { const f = k * hz; if (f >= a && f <= b) { t += s[k]; c++; } } return c ? t / c : null; };
  const c = cut * 1000, below = mdb(c - 1500, c - 300), above = mdb(c + 300, Math.min(c + 1500, SR / 2 - 50));
  const drop = below !== null && above !== null ? below - above : null;
  return { cut: round(cut, 2), drop: drop === null ? null : round(drop, 1), ref: round(ref, 1) };
}

// Huella de Opus (YouTube): por encima de 15,6 kHz pierde estéreo de golpe respecto a la banda de debajo.
// Medido con 464 pistas: avisa en 183 de 207 pasadas por Opus a 128 y en 10 de 464 sin convertir.
export function opusHint(chs) {
  if (chs.length < 2) return false;
  const n = 2048, N = 600, [l, r] = chs, L = l.length, w = hann(n), hz = SR / n, B = n / 2 + 1, m = new Float64Array(n), s = new Float64Array(n), pm = new Float64Array(B), ps = new Float64Array(B), fr = [];
  if (L < n * 50) return false;
  const band = (p, a, b) => { let t = 0, c = 0; for (let k = Math.ceil(a / hz); k * hz < b; k++) { t += p[k]; c++; } return t / c; }, ratio = (a, b) => Math.log((band(ps, a, b) + 1e-9) / (band(pm, a, b) + 1e-9));
  for (let i = 0; i < N; i++) {
    const o = Math.floor(i * (L - n) / (N - 1)); for (let j = 0; j < n; j++) { m[j] = (l[o + j] + r[o + j]) / 2; s[j] = (l[o + j] - r[o + j]) / 2; }
    rfftPower(m, 0, n, w, n, pm); rfftPower(s, 0, n, w, n, ps); fr.push([sum(pm), ratio(12000, 15600), ratio(15750, 19500)]);
  }
  const th = pct(sorted(fr.map(f => f[0])), 40), g = fr.filter(f => f[0] > th), a = g.map(f => f[1]), c = g.map(f => f[2]);
  return g.length > 50 && mean(c) - mean(a) < -1.5 && pct(sorted(c), 50) - pct(sorted(a), 50) < -1.5;
}

const es = (v, d = 1) => v.toFixed(d).replace('.', ',');
export function verdict(q, info) {
  const flags = [];
  if (!q) return { level: 'err', confidence: null, reason: 'Pista demasiado corta para analizarla.', flags: ['Demasiado corta'] };
  const cut = q.cut, drop = q.drop ?? 0, lp = info.lame?.lowpass, kbps = info.kbps || 0, lossless = LOSSLESS.includes(info.codec);
  const sharp = drop >= 18, medium = drop >= 10 && drop < 18;
  let level, confidence, reason;
  if (cut >= 19.5 || (lp >= 19000 && Math.abs(cut * 1000 - lp) <= 600)) {
    level = 'good'; confidence = 'alta'; reason = 'Los agudos llegan hasta arriba: sin señales de conversión.';
    if (cut < 19.5) reason = `El corte en ${es(cut)} kHz es el filtro normal del codificador (${es(lp / 1000)} kHz): sin señales de conversión.`;
  } else {
    level = cut >= 18.2 ? 'warn' : cut >= 17 ? 'ser' : 'bad';
    const approx = cut >= 19 ? 'un MP3 de 256' : cut >= 18.2 ? 'un MP3 de 192' : cut >= 17 ? 'un MP3 de 160' : 'un MP3 de 128 o menos';
    if (sharp) { confidence = 'alta'; reason = `Corte brusco en ${es(cut)} kHz (caída de ${es(drop, 0)} dB): es la huella de ${approx}.`; }
    else if (medium) { confidence = 'media'; reason = `Corte en ${es(cut)} kHz con caída moderada (${es(drop, 0)} dB): probablemente viene de ${approx}.`; }
    else { confidence = 'baja'; reason = `Los agudos bajan poco a poco hasta ${es(cut)} kHz, sin corte brusco: puede ser la propia producción y no una conversión. Compruébalo a oído.`; flags.push('Corte suave (dudoso)'); }
    if (sharp || medium) {
      if (lp >= 19000 && cut * 1000 < lp - 1500) { confidence = 'muy alta'; reason += ` Además, la etiqueta LAME dice que se codificó con filtro a ${es(lp / 1000)} kHz, así que el corte viene de una conversión anterior.`; flags.push('Transcodificado'); }
      if (lossless) flags.push('Sin pérdida falso');
      if (info.codec === 'mp3' && kbps >= 300) flags.push(level === 'warn' ? 'Posible falso 320' : 'Falso 320');
    }
  }
  if (info.codec === 'mp3' && kbps && kbps < 300 && info.mode !== 'VBR') flags.push(`MP3 ${kbps} kbps`);
  return { level, confidence, reason, flags };
}

/* ---------- BPM ---------- */
export function tempo(xIn, lo = 92, hi = 184) {
  let x = xIn; const max = 150 * SR_LOW;
  if (x.length > max) { const s = Math.floor((x.length - max) / 2); x = x.subarray(s, s + max); }
  const n = 1024, hop = 128, w = hann(n), B = n / 2 + 1, nfr = 1 + Math.floor((x.length - n) / hop), hz = SR_LOW / n, fps = SR_LOW / hop;
  if (nfr < 4) return [null, null];
  const full = new Float64Array(nfr - 1), low = new Float64Array(nfr - 1), pw = new Float64Array(B);
  let prev = new Float64Array(B), cur = new Float64Array(B);
  const kF = Math.ceil(5000 / hz), kL = Math.ceil(200 / hz);           // f < 5000 y f < 200
  for (let i = 0; i < nfr; i++) {
    rfftPower(x, i * hop, n, w, n, pw);
    for (let k = 0; k < kF; k++) cur[k] = Math.log1p(100 * Math.sqrt(pw[k]));
    if (i) { let a = 0, b = 0; for (let k = 0; k < kF; k++) { const d = cur[k] - prev[k]; if (d > 0) { a += d; if (k < kL) b += d; } } full[i - 1] = a; low[i - 1] = b; }
    [prev, cur] = [cur, prev];
  }
  const sf = std(full) + 1e-9, sl = std(low) + 1e-9;
  let o = full.map((v, i) => v / sf + 0.5 * low[i] / sl);
  const sm = smooth(o, Math.floor(fps * 0.5));
  o = o.map((v, i) => Math.max(0, v - sm[i]));
  if (o.length < fps * 10) return [null, null];
  const m = mean(o); o = o.map(v => v - m);
  const maxLag = Math.min(o.length, Math.ceil(fps * 60 / 58 * 16) + 4), ac = new Float64Array(maxLag);
  for (let l = 0; l < maxLag; l++) { let s = 0; for (let i = 0, e = o.length - l; i < e; i++) s += o[i] * o[i + l]; ac[l] = s; }
  const a0 = ac[0] + 1e-9; for (let l = 0; l < maxLag; l++) ac[l] /= a0;
  const at = lag => { const i = Math.floor(lag), f = lag - i; return i + 1 >= maxLag ? 0 : ac[i] * (1 - f) + ac[i + 1] * f; };
  const score = (b, K) => { const lag = fps * 60 / b; let s = 0; for (let k = 1; k <= K; k++) s += at(k * lag) / (1 + 0.15 * (k - 1)); return s; };
  const narrow = hi < lo * 2, from = narrow ? lo : 60, cands = narrow ? Math.round((hi - lo) * 4) + 1 : 560;   // rango de un estilo: se busca solo dentro
  const sc = new Float64Array(cands); for (let i = 0; i < cands; i++) sc[i] = score(from + i * 0.25, 4);
  let best = from + argmax(sc) * 0.25, opts = narrow ? [best] : [0.5, 1, 2].map(k => k * best).filter(b => b >= lo && b < hi);
  if (!opts.length) { let b = best; while (b < lo) b *= 2; while (b >= hi) b /= 2; opts = [b]; }
  best = opts.reduce((a, b) => score(b, 4) > score(a, 4) ? b : a);
  const fs = new Float64Array(60); for (let i = 0; i < 60; i++) fs[i] = score(best - 1.5 + i * 0.05, 16);
  const j = argmax(fs), med = pct(sorted(sc), 50), mx = sc[argmax(sc)];
  return [round(best - 1.5 + j * 0.05, 1), round(Math.min(1, Math.max(0, (fs[j] - med) / (mx - med + 1e-9))), 2)];
}

/* ---------- tonalidad ---------- */
const NOTES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
const CAM = [['8B', '3B', '10B', '5B', '12B', '7B', '2B', '9B', '4B', '11B', '6B', '1B'], ['5A', '12A', '7A', '2A', '9A', '4A', '11A', '6A', '1A', '8A', '3A', '10A']];
const KEY_W = [[1.12142, -0.22681, -0.62901, -0.50254, 0.71118, -0.25532, -0.06841, 0.51472, -0.23094, -0.27749, -0.05833, -0.09845],
  [1.79212, -0.16019, -0.25857, 0.6463, -0.43464, -0.30932, -0.64295, 0.95333, -0.32095, -1.0475, -0.0435, -0.17414]];
let bands = null;
export function keyEstimate(x) {
  const n = 16384, hop = n / 2, w = hann(n), B = n / 2 + 1, nb = 271, nfr = 1 + Math.floor((x.length - n) / hop);
  if (nfr <= 0) return null;
  if (!bands) {
    bands = Array.from({ length: nb }, () => []);
    for (let k = 1; k < B; k++) { const m = 69 + 12 * Math.log2(k * SR_LOW / n / 440); for (let b = Math.max(0, Math.floor((m - 21) * 3) - 1); b < Math.min(nb, (m - 21) * 3 + 2); b++) { const v = 1 - Math.abs(m - (21 + b / 3)) * 3; if (v > 0) bands[b].push([k, v]); } }
  }
  const L = new Float64Array(nb), pw = new Float64Array(B);
  for (let i = 0; i < nfr; i++) { rfftPower(x, i * hop, n, w, n, pw); for (let b = 0; b < nb; b++) { let s = 0; for (const [k, v] of bands[b]) s += pw[k] * v; L[b] += Math.log10(s + 1e-6); } }
  const v = L.map(a => 10 ** (a / nfr)), n3 = Math.floor(nb / 3) * 3, th = [0, 0, 0];
  for (let i = 0; i < n3; i++) th[i % 3] += v[i];
  const sh = [0, 1, -1][argmax(th)], s = [], midi = [];
  for (let i = 0; i < n3; i += 3) { const k = i + sh; if (k >= 0 && k < nb) { s.push(Math.log10(v[k] + 1e-6)); midi.push(21 + i / 3); } }
  const c = new Float64Array(12);
  s.forEach((a, i) => { let b = 0; for (let j = Math.max(0, i - 3); j <= Math.min(s.length - 1, i + 3); j++) b += s[j]; if (midi[i] >= 28 && midi[i] < 84) c[midi[i] % 12] += Math.max(0, a - b / 7); });
  const m = mean(c), sd = std(c) + 1e-9, z = c.map(a => (a - m) / sd), sc = [];
  for (const W of KEY_W) for (let t = 0; t < 12; t++) { let a = 0; for (let i = 0; i < 12; i++) a += W[i] * z[(i + t) % 12]; sc.push(a); }
  const j = argmax(sc), tot = sc.reduce((a, b) => a + Math.exp(b - sc[j]), 0), mode = j >= 12 ? 1 : 0, t = j % 12;
  return { key: NOTES[t] + (mode ? 'm' : ''), camelot: CAM[mode][t], key_conf: round(1 / tot, 2) };
}

/* ---------- volumen: EBU R128 ---------- */
function kcoef(fs) {
  let G = 3.999843853973347, Q = 0.7071752369554196, K = Math.tan(Math.PI * 1681.974450955533 / fs);
  const Vh = 10 ** (G / 20), Vb = Vh ** 0.4996667741545416; let a0 = 1 + K / Q + K * K;
  const a = [(Vh + Vb * K / Q + K * K) / a0, 2 * (K * K - Vh) / a0, (Vh - Vb * K / Q + K * K) / a0, 2 * (K * K - 1) / a0, (1 - K / Q + K * K) / a0];
  Q = 0.5003270373238773; K = Math.tan(Math.PI * 38.13547087602444 / fs); a0 = 1 + K / Q + K * K;
  return [a, [1, -2, 1, 2 * (K * K - 1) / a0, (1 - K / Q + K * K) / a0]];
}
export function loudness(chs, fs = SR) {
  const N = chs[0].length, hop = Math.round(fs / 10), nh = Math.floor(N / hop), e = new Float64Array(nh), [p, q] = kcoef(fs);
  for (const x of chs) {
    let a1 = 0, a2 = 0, b1 = 0, b2 = 0;
    for (let h = 0, i = 0; h < nh; h++) {
      let s = 0;
      for (const end = i + hop; i < end; i++) {
        const w = x[i] - p[3] * a1 - p[4] * a2, y = p[0] * w + p[1] * a1 + p[2] * a2; a2 = a1; a1 = w;
        const u = y - q[3] * b1 - q[4] * b2, z = u - 2 * b1 + b2; b2 = b1; b1 = u;
        s += z * z;
      }
      e[h] += s / hop;
    }
  }
  const LU = z => -0.691 + 10 * Math.log10(z), blocks = k => { const o = []; for (let i = 0; i + k <= nh; i++) { let s = 0; for (let j = 0; j < k; j++) s += e[i + j]; o.push(s / k); } return o; };
  let g = blocks(4).filter(z => LU(z) > -70), lufs = null, lra = null;
  if (g.length) { const r = LU(mean(g)) - 10; g = g.filter(z => LU(z) > r); lufs = round(LU(mean(g)), 1); }
  let st = blocks(30).filter(z => LU(z) > -70);
  if (st.length) { const r = LU(mean(st)) - 20, l = sorted(st.map(LU).filter(v => v > r)); lra = round(pct(l, 95) - pct(l, 10), 1); }
  return { lufs, lra, true_peak: truePeak(chs) };
}
let tpF = null;
function truePeak(chs) {                                               // sobremuestreo x4
  const H = 16;
  if (!tpF) tpF = [1, 2, 3].map(ph => { const f = new Float64Array(2 * H); let g = 0; for (let i = 0; i < 2 * H; i++) { const t = i - H + 1 - ph / 4; g += f[i] = Math.sin(Math.PI * t) / (Math.PI * t) * (0.5 + 0.5 * Math.cos(Math.PI * t / H)); } return f.map(v => v / g); });
  let pk = 0;
  for (const x of chs) for (let i = 0; i < x.length; i++) { const a = Math.abs(x[i]); if (a > pk) pk = a; }
  const th = pk * 0.5;                                                 // el pico entre muestras sale junto a muestras altas
  for (const x of chs) for (let i = H; i < x.length - H; i++) {
    if (Math.abs(x[i]) < th && Math.abs(x[i + 1]) < th) continue;
    for (const f of tpF) { let s = 0; for (let j = 0, k = i - H + 1; j < 2 * H; j++, k++) s += x[k] * f[j]; if (s < 0) s = -s; if (s > pk) pk = s; }
  }
  return pk > 0 ? round(20 * Math.log10(pk), 1) : null;
}

/* ---------- espectrograma (RGBA) ---------- */
export function spectrogram(x, W = 900, H = 300) {
  const n = 2048, B = n / 2 + 1, w = hann(n); if (x.length < n * 4) return null;
  const db = new Float32Array(W * B), pw = new Float64Array(B);
  for (let i = 0; i < W; i++) { rfftPower(x, Math.floor(i * (x.length - n) / (W - 1)), n, w, n, pw); for (let k = 0; k < B; k++) db[i * B + k] = 10 * Math.log10(pw[k] + 1e-18); }
  const top = pct(Float32Array.from(db).sort(), 99.5), stops = [[0, 0, 0, 0], [.25, 40, 10, 90], [.5, 170, 20, 110], [.72, 240, 90, 40], [.88, 255, 200, 60], [1, 255, 255, 230]];
  const cm = Array.from({ length: 256 }, (_, i) => { const t = i / 255; let j = 1; while (stops[j][0] < t) j++; const a = stops[j - 1], b = stops[j], f = (t - a[0]) / (b[0] - a[0]); return [1, 2, 3].map(c => a[c] + (b[c] - a[c]) * f); });
  const px = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) { const k = Math.floor((H - 1 - y) * (B - 1) / (H - 1)); for (let i = 0; i < W; i++) { const c = cm[Math.floor(Math.min(1, Math.max(0, (db[i * B + k] - top + 110) / 110)) * 255)], o = (y * W + i) * 4; px[o] = c[0]; px[o + 1] = c[1]; px[o + 2] = c[2]; px[o + 3] = 255; } }
  return { px, W, H };
}

/* ---------- huella: similitud ---------- */
export function fpCompare(a, b, index) {
  if (!a?.length || !b?.length) return [0, 0];
  if (!index) { index = new Map(); b.forEach((v, j) => { const l = index.get(v); if (!l) index.set(v, [j]); else if (l.length < 20) l.push(j); }); }
  const votes = new Map(), common = new Set();
  for (let i = 0; i < a.length; i++) { const l = index.get(a[i]); if (l) { common.add(a[i]); for (const j of l) votes.set(i - j, (votes.get(i - j) || 0) + 1); } }
  if (common.size < 10) return [0, 0];
  let off = 0, mv = -1; for (const [k, v] of votes) if (v > mv) { mv = v; off = k; }
  let best = 1;
  for (let o = off - 2; o <= off + 2; o++) {
    const sa = Math.max(0, o), sb = Math.max(0, -o), m = Math.min(a.length - sa, b.length - sb); if (m < 30) continue;
    let c = 0;
    for (let i = 0; i < m; i++) { let v = (a[sa + i] ^ b[sb + i]) >>> 0; v -= (v >>> 1) & 0x55555555; v = (v & 0x33333333) + ((v >>> 2) & 0x33333333); c += (((v + (v >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24; }
    best = Math.min(best, c / (32 * m));
  }
  return [round(Math.min(1, Math.max(0, 1 - best / 0.5)), 3), round(off * 0.1238, 1)];
}
