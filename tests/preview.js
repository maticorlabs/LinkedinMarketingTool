// Dev only: renders the dashboard outside Chrome's extension context with a fake chrome API.
// Seeds IndexedDB by running the fixture posts through the real classifier and lead code,
// so the store, the dashboard and the Excel builder can be checked in a normal browser tab.
import "../vendor/libphonenumber-min.js";
import "../li-rules.js";
import posts from "./fixtures/posts.mjs";

const mem = { local: {}, session: {} };
const listeners = [];
const area = (name) => ({
  async get(keys) {
    if (keys == null) return structuredClone(mem[name]);
    const out = {};
    for (const k of Array.isArray(keys) ? keys : [keys]) if (k in mem[name]) out[k] = structuredClone(mem[name][k]);
    return out;
  },
  async set(obj) {
    const changes = {};
    for (const [k, v] of Object.entries(obj)) { changes[k] = { oldValue: mem[name][k], newValue: v }; mem[name][k] = structuredClone(v); }
    listeners.forEach((f) => f(changes, name));
  },
  async remove(k) { delete mem[name][k]; }
});
const handlers = {};
const log = [];
globalThis.chrome = {
  storage: { local: area("local"), session: area("session"), onChanged: { addListener: (f) => listeners.push(f) } },
  runtime: {
    sendMessage: async (msg) => { log.push(msg.type); return handlers[msg.type] ? handlers[msg.type](msg) : { ok: true }; },
    onMessage: { addListener() {} },
    openOptionsPage() {},
    getURL: (p) => p
  },
  downloads: { download: async (o) => { window.__downloads = (window.__downloads || []).concat(o.filename); return 1; } }
};

await new Promise((r) => { const q = indexedDB.deleteDatabase("flf"); q.onsuccess = q.onerror = q.onblocked = () => r(); });

const store = await import("../store.js");
const { processPosts, markNotEmployer, restoreRejected } = await import("../leads.js");
const { buildFile } = await import("../export.js");

// Seed: one "sweep" over the fixture posts.
const fixturePosts = posts.map((p, i) => ({
  urn: `urn:li:activity:${(BigInt(Date.now() - i * 3600e3) << 22n) + BigInt(i)}`,
  text: p.text, author: p.author, links: p.links || [], promoted: !!p.promoted
}));
fixturePosts.forEach((p) => { p.postUrl = `https://www.linkedin.com/feed/update/${p.urn}/`; });
const result = await processPosts(fixturePosts, { mode: "sweep", query: { label: "Preview: fixture posts" } });
window.__seed = result;

const queries = globalThis.FLFRules.buildQueries({}).slice(0, 15);
await chrome.storage.session.set({ sweep: { id: "sw-preview", status: "running", trigger: "manual", startedAt: Date.now() - 600e3, queries, index: 4, stats: { queriesRun: 4, postsRead: 132, added: result.added, merged: result.merged, review: result.review, withEmail: result.withEmail, withPhone: result.withPhone, rejected: result.rejected }, perQuery: [] } });
await store.putSweep({ id: "sw-0", startedAt: Date.now() - 86400e3, finishedAt: Date.now() - 86000e3, trigger: "manual", status: "finished", stats: { queriesRun: 15, postsRead: 410, added: 21, withEmail: 9, withPhone: 4, rejected: { seeker: 30 } }, message: "21 new leads (9 with email, 4 with phone) from 410 posts in 15 searches." });

handlers["sweep:state"] = async () => ({ state: (await chrome.storage.session.get("sweep")).sweep, usage: { sweeps: 1, queries: 4, posts: 132 } });
handlers["sweep:start"] = async () => ({ error: "Preview only: sweeps run in the real extension." });
handlers["updateLead"] = async (m) => { const l = await store.updateLead(m.id, m.patch); store.notifyChange("leads"); return l; };
handlers["lead:notEmployer"] = async (m) => markNotEmployer(m.id);
handlers["rejected:restore"] = async (m) => restoreRejected(m.id);
handlers["logContact"] = async () => ({ count: 1 });
handlers["export:run"] = async () => {
  const [leads, sweeps] = await Promise.all([store.getLeads(), store.listSweeps(50)]);
  const day = new Date().toISOString().slice(0, 10);
  const master = await buildFile("master", { leads, sweeps, day });
  window.__xlsxBytes = master.bytes.length;
  return { results: [{ kind: "master", ok: true, filename: master.filename, count: master.count }] };
};

const html = await (await fetch("../dashboard.html")).text();
document.body.innerHTML = new DOMParser().parseFromString(html, "text/html").body.innerHTML.replace(/<script[\s\S]*?<\/script>/g, "");
await import("../dashboard.js");
window.__ready = true;
