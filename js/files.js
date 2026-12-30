// Carpetas y archivos del ordenador.
export const CAN_WRITE = 'showDirectoryPicker' in window;
const AUDIO = /\.(mp3|wav|flac|aiff?|m4a|aac|ogg|opus)$/i;
import { lang, t } from './i18n.js';
export const SKIP = ['_Sustituidas', '_Descartadas', '_Replaced', '_Discarded'];
export async function pickDir(id, mode) {
  if (CAN_WRITE) return { name: '', handle: await window.showDirectoryPicker({ id, mode }) };
  return new Promise(ok => { const i = document.createElement('input'); i.type = 'file'; i.webkitdirectory = true; i.onchange = () => ok({ files: [...i.files] }); i.oncancel = () => ok(null); i.click(); });
}
export const dirName = d => !d ? '' : d.handle ? d.handle.name : d.files[0]?.webkitRelativePath.split('/')[0] || t('Carpeta elegida');
export async function allow(d, mode) { if (!d.handle) return true; const o = { mode }; return await d.handle.queryPermission(o) === 'granted' || await d.handle.requestPermission(o) === 'granted'; }
export async function listAudio(d, exclude) {
  const out = [];
  if (d.files) for (const f of d.files) { const p = f.webkitRelativePath.split('/').slice(1); if (AUDIO.test(f.name) && !f.name.startsWith('._') && !p.some(x => SKIP.includes(x))) out.push({ path: p.join('/'), name: f.name, dir: p.slice(0, -1).join('/'), file: async () => f }); }
  else await (async function walk(h, dir) {
    for await (const e of h.values()) {
      const path = dir ? dir + '/' + e.name : e.name;
      if (e.kind === 'directory') { if (!e.name.startsWith('.') && !SKIP.includes(e.name) && path !== exclude) await walk(e, path); }
      else if (AUDIO.test(e.name) && !e.name.startsWith('._')) out.push({ path, name: e.name, dir, handle: e, parent: h, file: () => e.getFile() });
    }
  })(d.handle, '');
  return out.sort((a, b) => a.path.localeCompare(b.path, 'es'));
}
async function has(dir, name) { try { await dir.getFileHandle(name); return true; } catch (e) { if (e.name === 'NotFoundError') return false; if (e.name === 'TypeMismatchError') return true; throw e; } }
async function write(h, file) {
  const w = await h.createWritable();
  try { await w.write(file); await w.close(); } catch (e) { try { await w.abort(); } catch (_) { } throw e; }
  if ((await h.getFile()).size !== file.size) throw new Error('La copia no ha quedado completa. No se ha quitado nada.');
}
// Copia un archivo a una subcarpeta sin pisar nunca lo que haya
async function keep(root, folder, file) {
  const dir = await root.getDirectoryHandle(folder, { create: true }), [, a, b] = file.name.match(/^(.*?)(\.[^.]*)?$/s); let n = file.name;
  for (let i = 2; await has(dir, n); i++) n = `${a} (${i})${b || ''}`;
  await write(await dir.getFileHandle(n, { create: true }), file);
}
export async function discard(root, e) { await keep(root, lang === 'es' ? '_Descartadas' : '_Discarded', await e.file()); await e.parent.removeEntry(e.name); }
// Primero guarda la antigua, luego pone la nueva y solo al final quita la descarga
export async function replace(libRoot, down, old) {
  const nf = await down.file(), of = await old.file(), ext = n => n.match(/\.[^.]*$/)?.[0] || '', same = ext(down.name).toLowerCase() === ext(old.name).toLowerCase();
  const name = same ? old.name : old.name.slice(0, old.name.length - ext(old.name).length) + ext(down.name);
  if (!same && await has(old.parent, name)) throw new Error(`Ya existe «${name}» en esa carpeta.`);
  await keep(libRoot, lang === 'es' ? '_Sustituidas' : '_Replaced', of);
  const h = same ? old.handle : await old.parent.getFileHandle(name, { create: true });
  await write(h, nf);
  if (!same) await old.parent.removeEntry(old.name);
  await down.parent.removeEntry(down.name);
  return { entry: { ...old, name, path: old.dir ? old.dir + '/' + name : name, handle: h, file: () => h.getFile() }, renamed: !same };
}
