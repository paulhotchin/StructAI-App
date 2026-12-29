// StructAI data folder access (File System Access API, with browser-private OPFS as a fallback).
const DB = 'structai.folder', STORE = 'h', KEY = 'root';
let root = null;

const idb = () => new Promise((res, rej) => {
  const r = indexedDB.open(DB, 1);
  r.onupgradeneeded = () => r.result.createObjectStore(STORE);
  r.onsuccess = () => res(r.result);
  r.onerror = () => rej(r.error);
});
async function idbGet(k) {
  const db = await idb();
  return new Promise((res, rej) => { const q = db.transaction(STORE).objectStore(STORE).get(k); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); });
}
async function idbSet(k, v) {
  const db = await idb();
  return new Promise((res, rej) => { const t = db.transaction(STORE, 'readwrite'); t.objectStore(STORE).put(v, k); t.oncomplete = () => res(); t.onerror = () => rej(t.error); });
}
async function idbDel(k) {
  const db = await idb();
  return new Promise((res, rej) => { const t = db.transaction(STORE, 'readwrite'); t.objectStore(STORE).delete(k); t.oncomplete = () => res(); t.onerror = () => rej(t.error); });
}

const cmp = (a, b) => a.localeCompare(b, undefined, { sensitivity: 'base', numeric: true });
const notFound = e => e && (e.name === 'NotFoundError' || e.name === 'TypeMismatchError');

// "a/b/c" -> ["a","b","c"]; refuses ".." and characters Windows does not allow.
function parts(p) {
  const a = (p || '').split('/').filter(Boolean);
  if (a.some(x => x === '.' || x === '..' || /[\\:*?"<>|]/.test(x))) throw new Error('Invalid path: ' + p);
  return a;
}
function need() { if (!root) throw new Error('Data folder is not connected.'); }

async function dir(path, create = false) {
  need();
  let d = root;
  for (const n of parts(path)) d = await d.getDirectoryHandle(n, { create });
  return d;
}
async function tryDir(path) {
  try { return await dir(path); } catch (e) { if (notFound(e)) return null; throw e; }
}

export function isSupported() { return 'showDirectoryPicker' in window; }

export async function restore() {
  const s = await idbGet(KEY);
  if (!s) return { state: 'none' };
  if (s.kind === 'browser') {
    root = await (await navigator.storage.getDirectory()).getDirectoryHandle('kepler.data', { create: true });
    return { state: 'ready', kind: 'browser', name: 'Browser storage' };
  }
  const perm = await s.handle.queryPermission({ mode: 'readwrite' });
  if (perm === 'granted') { root = s.handle; return { state: 'ready', kind: 'disk', name: s.handle.name }; }
  return { state: 'needsPermission', kind: 'disk', name: s.handle.name };
}

export async function pick() {
  const h = await window.showDirectoryPicker({ id: 'structai-data', mode: 'readwrite' });
  root = h;
  await idbSet(KEY, { kind: 'disk', handle: h });
  return h.name;
}

export async function useBrowser() {
  root = await (await navigator.storage.getDirectory()).getDirectoryHandle('kepler.data', { create: true });
  await idbSet(KEY, { kind: 'browser' });
  return 'Browser storage';
}

// Must be called from a click: the browser shows a one-click Allow prompt (no file picker).
export async function reconnect() {
  const s = await idbGet(KEY);
  if (!s || !s.handle) return false;
  const p = await s.handle.requestPermission({ mode: 'readwrite' });
  if (p !== 'granted') return false;
  root = s.handle;
  return true;
}

export async function disconnect() { root = null; await idbDel(KEY); }

export async function listDirs(path) {
  const d = await tryDir(path);
  if (!d) return [];
  const out = [];
  for await (const [n, h] of d.entries()) if (h.kind === 'directory' && !n.startsWith('.')) out.push(n);
  return out.sort(cmp);
}

export async function listFiles(path, ext) {
  const d = await tryDir(path);
  if (!d) return [];
  const e = (ext || '').toLowerCase();
  const out = [];
  for await (const [n, h] of d.entries()) if (h.kind === 'file' && n.toLowerCase().endsWith(e)) out.push(n);
  return out.sort(cmp);
}

export async function readText(path) {
  const a = parts(path); const f = a.pop();
  const d = await tryDir(a.join('/'));
  if (!d) return null;
  try { return await (await (await d.getFileHandle(f)).getFile()).text(); }
  catch (e) { if (notFound(e)) return null; throw e; }
}

export async function writeText(path, text) {
  const a = parts(path); const f = a.pop();
  const d = await dir(a.join('/'), true);
  const w = await (await d.getFileHandle(f, { create: true })).createWritable();
  await w.write(text); await w.close();
}

export async function ensureDir(path) { await dir(path, true); }

export async function exists(path) {
  const a = parts(path);
  if (!a.length) return true;
  const n = a.pop();
  const d = await tryDir(a.join('/'));
  if (!d) return false;
  try { await d.getDirectoryHandle(n); return true; } catch (e) { if (!notFound(e)) throw e; }
  try { await d.getFileHandle(n); return true; } catch (e) { if (notFound(e)) return false; throw e; }
}

export async function remove(path) {
  const a = parts(path);
  if (!a.length) throw new Error('Refusing to remove the data folder itself.');
  const n = a.pop();
  const d = await tryDir(a.join('/'));
  if (!d) return;
  try { await d.removeEntry(n, { recursive: true }); } catch (e) { if (e.name !== 'NotFoundError') throw e; }
}

async function copyInto(src, dst) {
  for await (const [n, h] of src.entries()) {
    if (h.kind === 'directory') await copyInto(h, await dst.getDirectoryHandle(n, { create: true }));
    else {
      const f = await h.getFile();
      const w = await (await dst.getFileHandle(n, { create: true })).createWritable();
      await w.write(f); await w.close();
    }
  }
}

// Copies a file or a whole folder.
export async function copy(from, to) {
  const fa = parts(from), ta = parts(to);
  if ((ta.join('/') + '/').startsWith(fa.join('/') + '/')) throw new Error('Cannot copy a folder into itself.');
  const sd = await tryDir(from);
  if (sd) { await copyInto(sd, await dir(to, true)); return; }
  const sn = fa.pop();
  const sp = await tryDir(fa.join('/'));
  if (!sp) throw new Error('Not found: ' + from);
  const file = await (await sp.getFileHandle(sn)).getFile();
  const tn = ta.pop();
  const td = await dir(ta.join('/'), true);
  const w = await (await td.getFileHandle(tn, { create: true })).createWritable();
  await w.write(file); await w.close();
}

// "Save As" that starts in the folder holding `path`. Returns the saved file name, null if cancelled.
export async function saveAs(path, text) {
  const a = parts(path); const name = a.pop();
  const d = await dir(a.join('/'), true);
  if ('showSaveFilePicker' in window) {
    try {
      const h = await window.showSaveFilePicker({
        suggestedName: name, startIn: d,
        types: [{ description: 'MGD file', accept: { 'text/plain': ['.mgd'] } }]
      });
      const w = await h.createWritable(); await w.write(text); await w.close();
      return h.name;
    } catch (e) {
      if (e && e.name === 'AbortError') return null;
      // browser-storage folder (or no picker): fall through to a normal download
    }
  }
  const url = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
  const el = document.createElement('a'); el.href = url; el.download = name;
  document.body.appendChild(el); el.click(); el.remove(); URL.revokeObjectURL(url);
  return name;
}
