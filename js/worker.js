import * as E from './engine.js';
import createChromaprint from '../vendor/chromaprint.js';
import { MPEGDecoder } from '../vendor/mpg123.js';
// El decodificador MP3 del navegador recorta los picos y falsea el espectro: se usa mpg123, que conserva todo.
async function mp3(buf) {
  const d = new MPEGDecoder(); await d.ready;
  try { const { channelData, samplesDecoded, sampleRate } = d.decode(new Uint8Array(buf)); return samplesDecoded ? channelData.slice(0, 2).map(c => E.resample(c, sampleRate, E.SR)) : null; } finally { d.free(); }
}
let cp = null;
async function fingerprint(low) {                                      // huella Chromaprint de los primeros 4 minutos
  cp ??= createChromaprint();
  const M = await cp, n = Math.min(low.length, 240 * E.SR_LOW), ptr = M._malloc(n * 2), ctx = M._chromaprint_new(1), out = M._malloc(8);
  try {
    const s = new Int16Array(n); for (let i = 0; i < n; i++) s[i] = Math.max(-32768, Math.min(32767, Math.round(low[i] * 32767)));
    M.HEAP16.set(s, ptr / 2);
    if (!M._chromaprint_start(ctx, E.SR_LOW, 1) || !M._chromaprint_feed(ctx, ptr, n) || !M._chromaprint_finish(ctx) || !M._chromaprint_get_raw_fingerprint(ctx, out, out + 4)) return [];
    const p = M.HEAP32[out / 4], len = M.HEAP32[out / 4 + 1], r = Array.from(M.HEAP32.subarray(p / 4, p / 4 + len), v => v >>> 0);
    M._free(p); return r;
  } finally { M._chromaprint_free(ctx); M._free(ptr); M._free(out); }
}
onmessage = async ({ data: { id, chs, mp3: raw, info, mode, range } }) => {
  try {
    if (raw) chs = await mp3(raw);
    if (!chs?.[0]?.length) return postMessage({ id, r: null });
    const mono = E.toMono(chs), low = E.decimate4(mono), r = { fp: await fingerprint(low), duration: mono.length / E.SR };
    if (mode === 'full') {
      const q = E.quality(mono), [bpm, bpm_conf] = E.tempo(low, ...range);
      Object.assign(r, { quality: q, ...E.verdict(q, info), bpm, bpm_conf, ...E.keyEstimate(low), ...E.loudness(chs) });
      if (r.level === 'good' && E.opusHint(chs)) { r.flags.push('Posible YouTube'); r.reason += ' Pero pierde estéreo de golpe en los agudos, como el audio sacado de YouTube. Es un indicio, no una prueba: escúchala o compárala con otra copia.'; }
      const s = E.spectrogram(mono);
      if (s) { const c = new OffscreenCanvas(s.W, s.H); c.getContext('2d').putImageData(new ImageData(s.px, s.W, s.H), 0, 0); r.png = await c.convertToBlob({ type: 'image/png' }); }
    }
    postMessage({ id, r });
  } catch (e) { postMessage({ id, error: String(e?.message || e) }); }
};
