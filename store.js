// IndexedDB storage for leads, rejected posts, sweeps and feedback.
// One lead schema for every source, so the next version can sync it to a database.
// Shared by the background worker, the dashboard, the popup and the offscreen page.

const DB_NAME = "flf";
const DB_VERSION = 1;
const REJECTED_KEEP = 300;
let dbPromise = null;

function openDb() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains("leads")) {
          const s = db.createObjectStore("leads", { keyPath: "id" });
          s.createIndex("foundAt", "foundAt");
          s.createIndex("fingerprint", "fingerprint");
        }
        if (!db.objectStoreNames.contains("seen")) db.createObjectStore("seen", { keyPath: "id" }).createIndex("at", "at");
        if (!db.objectStoreNames.contains("rejected")) db.createObjectStore("rejected", { keyPath: "id" }).createIndex("at", "at");
        if (!db.objectStoreNames.contains("sweeps")) db.createObjectStore("sweeps", { keyPath: "id" }).createIndex("startedAt", "startedAt");
        if (!db.objectStoreNames.contains("feedback")) db.createObjectStore("feedback", { keyPath: "id" }).createIndex("at", "at");
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => { db.close(); dbPromise = null; };
        resolve(db);
      };
      req.onerror = () => { dbPromise = null; reject(req.error); };
    });
  }
  return dbPromise;
}

const done = (r) => new Promise((resolve, reject) => { r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });

// Runs fn inside one transaction. fn may only await IndexedDB requests.
async function tx(stores, mode, fn) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const t = db.transaction(stores, mode);
    let result;
    t.oncomplete = () => resolve(result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error || new Error("Storage transaction aborted"));
    Promise.resolve()
      .then(() => fn(t))
      .then((r) => { result = r; }, (e) => { try { t.abort(); } catch { /* already finished */ } reject(e); });
  });
}

// ---------- Change events ----------
const channel = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel("flf-data") : null;
export function notifyChange(kind = "leads") { try { channel && channel.postMessage({ kind, at: Date.now() }); } catch { /* closed */ } }
export function onChange(fn) {
  if (typeof BroadcastChannel === "undefined") return () => {};
  const c = new BroadcastChannel("flf-data");
  c.onmessage = (e) => fn(e.data || {});
  return () => c.close();
}

// ---------- Leads ----------
export const getLead = (id) => tx("leads", "readonly", (t) => done(t.objectStore("leads").get(id)));

export async function getLeads() {
  const all = await tx("leads", "readonly", (t) => done(t.objectStore("leads").getAll()));
  return all.sort((a, b) => (b.foundAt || 0) - (a.foundAt || 0));
}

export const countLeads = () => tx("leads", "readonly", (t) => done(t.objectStore("leads").count()));

export const putLead = (lead) => tx("leads", "readwrite", (t) => done(t.objectStore("leads").put(lead)));

export function putLeads(leads) {
  if (!leads.length) return Promise.resolve();
  return tx("leads", "readwrite", (t) => {
    const s = t.objectStore("leads");
    for (const l of leads) s.put(l);
  });
}

export function updateLead(id, patch) {
  return tx("leads", "readwrite", async (t) => {
    const s = t.objectStore("leads");
    const lead = await done(s.get(id));
    if (!lead) throw new Error("Lead not found.");
    const next = typeof patch === "function" ? patch(lead) : Object.assign(lead, patch);
    await done(s.put(next));
    return next;
  });
}

export function deleteLeads(ids) {
  return tx("leads", "readwrite", (t) => {
    const s = t.objectStore("leads");
    for (const id of ids) s.delete(id);
  });
}

export async function findByFingerprint(fp) {
  if (!fp) return null;
  return tx("leads", "readonly", (t) => done(t.objectStore("leads").index("fingerprint").get(fp)));
}

// Deletes untouched leads (status new or dismissed) older than the cutoff.
export function pruneLeads(cutoff) {
  return tx("leads", "readwrite", (t) => new Promise((resolve, reject) => {
    let removed = 0;
    const req = t.objectStore("leads").index("foundAt").openCursor(IDBKeyRange.upperBound(cutoff));
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      const c = req.result;
      if (!c) return resolve(removed);
      if (c.value.status === "new" || c.value.status === "dismissed") { c.delete(); removed++; }
      c.continue();
    };
  }));
}

// ---------- Posts already looked at (so repeats aren't re-checked or re-counted) ----------
export function filterUnseen(ids) {
  return tx("seen", "readonly", async (t) => {
    const s = t.objectStore("seen");
    const out = [];
    for (const id of ids) if (!(await done(s.getKey(id)))) out.push(id);
    return out;
  });
}

export function markSeen(ids) {
  if (!ids.length) return Promise.resolve();
  const at = Date.now();
  return tx("seen", "readwrite", (t) => { const s = t.objectStore("seen"); for (const id of ids) s.put({ id, at }); });
}

export function pruneSeen(cutoff) {
  return tx("seen", "readwrite", (t) => new Promise((resolve, reject) => {
    const req = t.objectStore("seen").index("at").openCursor(IDBKeyRange.upperBound(cutoff));
    req.onerror = () => reject(req.error);
    req.onsuccess = () => { const c = req.result; if (!c) return resolve(); c.delete(); c.continue(); };
  }));
}

// ---------- Rejected posts (newest 300, for checking the filter) ----------
export function addRejected(entries) {
  if (!entries.length) return Promise.resolve();
  return tx("rejected", "readwrite", async (t) => {
    const s = t.objectStore("rejected");
    for (const e of entries) s.put(e);
    const total = await done(s.count());
    let extra = total - REJECTED_KEEP;
    if (extra <= 0) return;
    await new Promise((resolve, reject) => {
      const req = s.index("at").openCursor();
      req.onerror = () => reject(req.error);
      req.onsuccess = () => {
        const c = req.result;
        if (!c || extra <= 0) return resolve();
        c.delete(); extra--; c.continue();
      };
    });
  });
}

export async function listRejected() {
  const all = await tx("rejected", "readonly", (t) => done(t.objectStore("rejected").getAll()));
  return all.sort((a, b) => b.at - a.at);
}
export const getRejected = (id) => tx("rejected", "readonly", (t) => done(t.objectStore("rejected").get(id)));
export const deleteRejected = (id) => tx("rejected", "readwrite", (t) => done(t.objectStore("rejected").delete(id)));

// ---------- Sweeps and feedback ----------
export const putSweep = (sweep) => tx("sweeps", "readwrite", (t) => done(t.objectStore("sweeps").put(sweep)));
export async function listSweeps(limit = 50) {
  const all = await tx("sweeps", "readonly", (t) => done(t.objectStore("sweeps").getAll()));
  return all.sort((a, b) => b.startedAt - a.startedAt).slice(0, limit);
}

export const addFeedback = (entry) => tx("feedback", "readwrite", (t) => done(t.objectStore("feedback").put(entry)));
export async function listFeedback() {
  const all = await tx("feedback", "readonly", (t) => done(t.objectStore("feedback").getAll()));
  return all.sort((a, b) => b.at - a.at);
}

// ---------- One-time move from chrome.storage.local (v1.0 kept all leads in one object) ----------
export async function migrateFromStorage() {
  if (typeof chrome === "undefined" || !chrome.storage) return 0;
  const { leads, leadsMigrated } = await chrome.storage.local.get(["leads", "leadsMigrated"]);
  if (leadsMigrated) return 0;
  const list = Object.values(leads || {}).filter((l) => l && l.id);
  await putLeads(list);
  await chrome.storage.local.set({ leadsMigrated: true });
  await chrome.storage.local.remove("leads");
  return list.length;
}
