// wwwroot/js/structai-fs.js
const dbp = new Promise((res, rej) => {
    const r = indexedDB.open('structai', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
});
const kv = async (mode, fn) => {
    const db = await dbp;
    return new Promise((res, rej) => {
        const t = db.transaction('kv', mode);
        const q = fn(t.objectStore('kv')); t.oncomplete = () => res(q.result); t.onerror = () => rej(t.error);
    });
};

window.structaiFs = {
    async pickRoot() {            // call from a button click; user selects the "data" folder
        const h = await showDirectoryPicker({ id: 'structai-data', mode: 'readwrite' });
        await kv('readwrite', s => s.put(h, 'root')); return h.name;
    },
    async ensureRoot() {          // call from a click each new session
        const h = await kv('readonly', s => s.get('root')); if (!h) return false;
        const o = { mode: 'readwrite' };
        return (await h.queryPermission(o)) === 'granted' || (await h.requestPermission(o)) === 'granted';
    },
    async listJobs() {
        const h = await kv('readonly', s => s.get('root')); const out = [];
        for await (const [n, e] of h.entries()) if (e.kind === 'directory') out.push(n);
        return out.sort();
    },
    async readJobFile(jobId, name) {
        const root = await kv('readonly', s => s.get('root'));
        const dir = await root.getDirectoryHandle(jobId);
        return new Uint8Array(await (await (await dir.getFileHandle(name)).getFile()).arrayBuffer());
    },
    async writeJobFile(jobId, name, bytes) {
        const root = await kv('readonly', s => s.get('root'));
        const dir = await root.getDirectoryHandle(jobId, { create: true });
        const w = await (await dir.getFileHandle(name, { create: true })).createWritable();
        await w.write(bytes); await w.close();
    }
};
