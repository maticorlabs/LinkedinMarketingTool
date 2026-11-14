// Offscreen page: builds export files from IndexedDB and hands back a blob URL that the
// background worker passes to chrome.downloads.
import * as store from "./store.js";
import { buildFile } from "./export.js";

chrome.runtime.onMessage.addListener((msg, _sender, send) => {
  if (!msg || msg.target !== "offscreen") return false;
  handle(msg).then(send, (e) => send({ error: e.message || String(e) }));
  return true;
});

async function handle(msg) {
  if (msg.type === "revoke") {
    URL.revokeObjectURL(msg.url);
    return { ok: true };
  }
  if (msg.type === "build") {
    const [leads, sweeps] = await Promise.all([store.getLeads(), store.listSweeps(200)]);
    const file = await buildFile(msg.kind, { leads, sweeps, day: msg.day, reasonText: msg.reasonText });
    if (!file) return { empty: true };
    const url = URL.createObjectURL(new Blob([file.bytes], { type: file.mime }));
    return { url, filename: file.filename, count: file.count, reviewCount: file.reviewCount };
  }
  throw new Error("Unknown offscreen request");
}
