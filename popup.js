import * as store from "./store.js";
import { todayKey } from "./lib.js";

const $ = (id) => document.getElementById(id);
let busy = false;

async function render() {
  const [leads, r] = await Promise.all([store.getLeads(), chrome.runtime.sendMessage({ type: "sweep:state" }).catch(() => null)]);
  const today = todayKey();
  const n = leads.filter((l) => l.status === "new" && l.classification !== "review" && todayKey(new Date(l.foundAt)) === today).length;
  $("count").textContent = `${n} new today`;
  const s = r && r.state;
  const active = s && (s.status === "running" || s.status === "waiting");
  $("sweep").textContent = active ? "Stop sweep" : "Start LinkedIn sweep";
  $("progress").hidden = !active;
  if (active) {
    $("bar").style.width = `${Math.round((s.index / s.queries.length) * 100)}%`;
    $("info").textContent = `Sweep running: search ${s.index + 1} of ${s.queries.length}. ${s.stats.added} new leads, ${s.stats.withEmail} with email, ${s.stats.withPhone} with phone.`;
  } else if (s) {
    $("info").textContent = s.message || "Last sweep finished.";
  } else {
    $("info").textContent = `${leads.length} leads saved. Start a sweep, or browse LinkedIn and clear employer posts are saved as you scroll.`;
  }
  $("sweep").disabled = busy;
}

$("open").addEventListener("click", () => chrome.runtime.openOptionsPage());
$("sweep").addEventListener("click", async () => {
  busy = true;
  $("sweep").disabled = true;
  const r = await chrome.runtime.sendMessage({ type: "sweep:state" }).catch(() => null);
  const active = r && r.state && (r.state.status === "running" || r.state.status === "waiting");
  const res = await chrome.runtime.sendMessage({ type: active ? "sweep:stop" : "sweep:start" }).catch((e) => ({ error: e.message }));
  busy = false;
  if (res && res.error) $("info").textContent = res.error;
  else render();
  $("sweep").disabled = false;
});

chrome.storage.onChanged.addListener((changes, area) => { if (area === "session" && changes.sweep) render(); });
store.onChange(render);
render();
