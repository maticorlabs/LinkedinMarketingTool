import { getLeads, getMeta, getSettings, todayKey } from "./lib.js";

async function render() {
  const [leads, meta, settings] = await Promise.all([getLeads(), getMeta(), getSettings()]);
  const { runState } = await chrome.storage.local.get("runState");
  const today = todayKey();
  const n = Object.values(leads).filter((l) => l.status === "new" && todayKey(new Date(l.foundAt)) === today).length;
  document.getElementById("count").textContent = `${n} new today`;
  const errors = Object.entries(meta.lastRunStats || {}).filter(([, s]) => s.error).map(([k]) => k);
  document.getElementById("info").textContent = runState?.running ? "Finding leads…"
    : `${meta.lastRun ? `Last checked ${new Date(meta.lastRun).toLocaleString()}` : "Not run yet"}. Runs daily at ${settings.runTime}.${errors.length ? ` Couldn't load: ${errors.join(", ")}.` : ""}`;
  document.getElementById("run").disabled = !!runState?.running;
}

document.getElementById("open").addEventListener("click", () => chrome.runtime.openOptionsPage());
document.getElementById("run").addEventListener("click", async () => {
  document.getElementById("run").disabled = true;
  document.getElementById("info").textContent = "Finding leads…";
  await chrome.runtime.sendMessage({ type: "runNow" });
  render();
});
chrome.storage.onChanged.addListener(render);
render();
