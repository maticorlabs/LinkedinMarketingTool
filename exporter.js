// Background side of exporting: asks the offscreen page to build the Excel files, then
// saves them under Downloads/LeadFinder with chrome.downloads.
import { getMeta, saveMeta, todayKey } from "./lib.js";

const OFFSCREEN_URL = "offscreen.html";
let creating = null;

async function ensureOffscreen() {
  const contexts = chrome.runtime.getContexts
    ? await chrome.runtime.getContexts({ contextTypes: ["OFFSCREEN_DOCUMENT"], documentUrls: [chrome.runtime.getURL(OFFSCREEN_URL)] })
    : [];
  if (contexts.length) return;
  if (!creating) {
    creating = chrome.offscreen.createDocument({
      url: OFFSCREEN_URL,
      reasons: ["BLOBS"],
      justification: "Build Excel files of saved leads for download"
    }).finally(() => { creating = null; });
  }
  await creating;
}

function waitForDownload(id) {
  return new Promise((resolve) => {
    const listener = (d) => {
      if (d.id !== id || !d.state) return;
      if (d.state.current === "complete") { chrome.downloads.onChanged.removeListener(listener); resolve({ ok: true }); }
      else if (d.state.current === "interrupted") { chrome.downloads.onChanged.removeListener(listener); resolve({ error: (d.error && d.error.current) || "interrupted" }); }
    };
    chrome.downloads.onChanged.addListener(listener);
  });
}

async function save(url, filename) {
  const first = await chrome.downloads.download({ url, filename, conflictAction: "overwrite", saveAs: false })
    .then((id) => waitForDownload(id), (e) => ({ error: e.message }));
  if (first.ok) return { ok: true, filename };
  // Usually the file is open in Excel (locked). Save a timestamped copy instead.
  const d = new Date();
  const stamp = `${todayKey(d)} ${String(d.getHours()).padStart(2, "0")}${String(d.getMinutes()).padStart(2, "0")}`;
  const alt = filename.replace(/\.xlsx$/, ` (${stamp}).xlsx`);
  const second = await chrome.downloads.download({ url, filename: alt, conflictAction: "uniquify", saveAs: false })
    .then((id) => waitForDownload(id), (e) => ({ error: e.message }));
  return second.ok ? { ok: true, filename: alt, fallback: true, firstError: first.error } : { error: second.error || first.error, filename };
}

// kinds: ["master", "daily"]. Returns one result per file.
export async function exportFiles(kinds = ["master", "daily"], reasonText = null) {
  await ensureOffscreen();
  const results = [];
  for (const kind of kinds) {
    let built;
    try {
      built = await chrome.runtime.sendMessage({ target: "offscreen", type: "build", kind, day: todayKey(), reasonText });
    } catch (e) {
      built = { error: e.message };
    }
    if (!built || built.error) { results.push({ kind, error: (built && built.error) || "Couldn't build the file." }); continue; }
    if (built.empty) { results.push({ kind, skipped: true }); continue; }
    const r = await save(built.url, built.filename);
    chrome.runtime.sendMessage({ target: "offscreen", type: "revoke", url: built.url }).catch(() => {});
    results.push({ kind, count: built.count, reviewCount: built.reviewCount, ...r });
  }
  const meta = await getMeta();
  meta.lastExport = { at: Date.now(), results };
  await saveMeta(meta);
  return results;
}
