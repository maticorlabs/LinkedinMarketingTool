import { getSettings, saveSettings, getLeads, getMeta, todayKey, fillTemplate, safeUrl, STATUSES } from "./lib.js";

const $ = (s) => document.querySelector(s);
let settings, leads = {}, meta = {}, runState = {};

const send = async (msg) => {
  const res = await chrome.runtime.sendMessage(msg);
  if (res?.error) throw new Error(res.error);
  return res;
};

function el(tag, attrs = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === "class") n.className = v;
    else if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
    else n.setAttribute(k, v === true ? "" : v);
  }
  for (const k of kids.flat()) if (k != null && k !== false) n.append(k instanceof Node ? k : String(k));
  return n;
}

let toastTimer;
function toast(text) {
  const t = $("#toast");
  t.textContent = text; t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => (t.hidden = true), 4200);
}

function ago(ts) {
  if (!ts) return "";
  const m = Math.round((Date.now() - ts) / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  return d === 1 ? "yesterday" : `${d} days ago`;
}

function heat(score) {
  if (score >= 60) return "var(--heat-hi)";
  if (score >= 35) return "var(--heat-mid)";
  return "var(--heat-lo)";
}

const contactedToday = () => meta.contactLog?.[todayKey()] || 0;

async function markContacted(lead) {
  if (lead.status === "new") {
    await send({ type: "updateLead", id: lead.id, patch: { status: "contacted", contactedAt: Date.now() } });
    const { count } = await send({ type: "logContact" });
    if (count > settings.dailyCap) toast(`That's ${count} contacts today, over your limit of ${settings.dailyCap}. Consider stopping for today.`);
  }
}

async function copy(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
}

// ---------- Lead row ----------
function leadRow(lead) {
  const url = safeUrl(lead.url);
  const profile = safeUrl(lead.profileUrl);
  const who = [lead.person || lead.handle, lead.headline || lead.company, lead.source, `posted ${ago(lead.postedAt)}`]
    .filter(Boolean).join(", ");

  const snippet = el("p", { class: "snippet", title: "Click to expand" }, lead.snippet || "");
  snippet.addEventListener("click", () => snippet.classList.toggle("open"));

  const contact = el("div", { class: "contact" });
  if (lead.email) {
    contact.append(el("span", {}, el("span", { class: "label" }, "Email "),
      el("a", { href: `mailto:${encodeURIComponent(lead.email).replace("%40", "@")}` }, lead.email),
      lead.emailSource ? el("span", { class: "label" }, ` (${lead.emailSource}${lead.emailConfidence != null ? `, ${lead.emailConfidence}% confidence` : ""}${lead.emailNote ? `, ${lead.emailNote}` : ""})`) : ""));
  }
  if (lead.phone) contact.append(el("span", {}, el("span", { class: "label" }, "Phone "), lead.phone));

  const findBtn = el("button", { class: "btn small", type: "button" }, lead.email ? "Look up again" : "Find email");
  findBtn.addEventListener("click", async () => {
    findBtn.disabled = true; findBtn.textContent = "Looking up…";
    try { const r = await send({ type: "findEmail", id: lead.id }); toast(`Found ${r.email}`); }
    catch (e) { toast(e.message); findBtn.disabled = false; findBtn.textContent = "Find email"; }
  });

  const companyInput = el("input", { class: "company", type: "text", placeholder: "Company or domain", value: lead.company || "", "aria-label": "Company" });
  companyInput.addEventListener("change", () => send({ type: "updateLead", id: lead.id, patch: { company: companyInput.value.trim() } }));

  const noteBtn = el("button", { class: "btn small", type: "button" }, profile ? "Copy note, open profile" : "Copy LinkedIn note");
  noteBtn.addEventListener("click", async () => {
    let note = fillTemplate(settings.linkedinTemplate, lead, settings);
    const long = note.length > 300;
    if (long) note = note.slice(0, 299).replace(/\s+\S*$/, "") + "…";
    const ok = await copy(note);
    if (profile) window.open(profile, "_blank", "noopener");
    toast(ok ? `Note copied${long ? " (shortened to 300 characters)" : ""}. Paste it into the Connect or Message box, then mark the lead as contacted.` : "Couldn't copy. Check clipboard permissions.");
  });

  const emailBtn = el("button", { class: "btn small", type: "button" }, lead.email ? "Draft email" : "Copy email text");
  emailBtn.addEventListener("click", async () => {
    const subject = fillTemplate(settings.emailSubject, lead, settings);
    const body = fillTemplate(settings.emailTemplate, lead, settings);
    if (lead.email) {
      window.open(`mailto:${lead.email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`, "_blank");
      toast("Email draft opened in your mail app. Mark the lead as contacted once you send it.");
    } else {
      const ok = await copy(`${subject}\n\n${body}`);
      toast(ok ? "Email text copied. Reply on the original post or find an email first." : "Couldn't copy.");
    }
  });

  const status = el("select", { "aria-label": "Status" }, STATUSES.map((s) =>
    el("option", { value: s, selected: s === lead.status }, s[0].toUpperCase() + s.slice(1))));
  status.addEventListener("change", async () => {
    if (status.value === "contacted" && lead.status === "new") return markContacted(lead);
    await send({ type: "updateLead", id: lead.id, patch: { status: status.value } });
  });

  const notes = el("textarea", { class: "notes", rows: "1", placeholder: "Notes", "aria-label": "Notes" });
  notes.value = lead.notes || "";
  notes.addEventListener("change", () => send({ type: "updateLead", id: lead.id, patch: { notes: notes.value } }));

  const row = el("article", { class: `lead${lead.status === "dismissed" ? " dim" : ""}`, style: `--heat:${heat(lead.score)}` },
    el("div", {},
      el("h3", {}, url ? el("a", { href: url, target: "_blank", rel: "noopener" }, lead.title || "Untitled") : (lead.title || "Untitled")),
      el("p", { class: "who" }, who)),
    el("div", { class: "score", title: "Match score" }, el("b", {}, lead.score ?? 0), el("span", {}, "match")),
    snippet,
    lead.matched?.length ? el("div", { class: "chips" }, lead.matched.slice(0, 8).map((m) => el("span", { class: "chip" }, m))) : null,
    contact.childNodes.length ? contact : null,
    el("div", { class: "actions" },
      url ? el("a", { class: "btn small", href: url, target: "_blank", rel: "noopener" }, "Open post") : null,
      profile ? el("a", { class: "btn small", href: profile, target: "_blank", rel: "noopener" }, "Profile") : null,
      companyInput, findBtn, noteBtn, emailBtn,
      el("span", { class: "spacer" }), status),
    notes);
  return row;
}

function emptyState(title, text) {
  return el("div", { class: "empty" }, el("h2", {}, title), el("p", {}, text));
}

// ---------- Views ----------
function renderHeader() {
  const last = meta.lastRun ? `Last checked ${ago(meta.lastRun)}` : "Not run yet";
  const next = settings ? `next run daily at ${settings.runTime}` : "";
  $("#runInfo").textContent = runState.running ? "Finding leads…" : `${last}, ${next}.`;
  const c = contactedToday();
  const cap = $("#capInfo");
  cap.textContent = `${c} of ${settings.dailyCap} contacted today`;
  cap.classList.toggle("over", c > settings.dailyCap);
  const btn = $("#runNow");
  btn.disabled = !!runState.running;
  btn.textContent = runState.running ? "Finding leads…" : "Find leads now";
}

function renderToday() {
  const stats = meta.lastRunStats || {};
  const box = $("#sourceStats");
  box.replaceChildren(...Object.entries(stats).map(([name, s]) =>
    s.error ? el("span", { class: "err", title: s.error }, `${name}: couldn't load (${s.error})`)
            : el("span", {}, `${name}: ${s.added} new of ${s.fetched}`)));

  const today = todayKey();
  const list = Object.values(leads)
    .filter((l) => l.status === "new" && todayKey(new Date(l.foundAt)) === today)
    .sort((a, b) => b.score - a.score);
  const target = $("#todayList");
  if (!list.length) {
    target.replaceChildren(emptyState(
      meta.lastRunDate === today ? "No new leads today yet" : "Today's run hasn't happened yet",
      meta.lastRunDate === today
        ? "Every source has been checked. Try lowering the minimum score or adding skills in Settings, or save leads from LinkedIn while you browse."
        : `Leads are collected daily at ${settings.runTime}. Press "Find leads now" to check right away.`));
  } else target.replaceChildren(...list.map(leadRow));
}

function filteredPipeline() {
  const q = $("#search").value.trim().toLowerCase();
  const st = $("#statusFilter").value;
  const src = $("#sourceFilter").value;
  const sort = $("#sortBy").value;
  return Object.values(leads)
    .filter((l) => st === "all" || (st === "active" ? l.status !== "dismissed" : l.status === st))
    .filter((l) => src === "all" || (l.sourceKey || l.source) === src)
    .filter((l) => !q || [l.title, l.company, l.person, l.handle, l.notes, l.snippet].join(" ").toLowerCase().includes(q))
    .sort((a, b) => sort === "found" ? b.foundAt - a.foundAt : b.score - a.score || b.foundAt - a.foundAt);
}

function renderPipeline() {
  const sel = $("#sourceFilter");
  const current = sel.value;
  const sources = [...new Set(Object.values(leads).map((l) => l.sourceKey || l.source))].sort();
  sel.replaceChildren(el("option", { value: "all" }, "All sources"), ...sources.map((s) => el("option", { value: s, selected: s === current }, s)));
  const list = filteredPipeline();
  $("#pipelineList").replaceChildren(...(list.length ? list.slice(0, 300).map(leadRow)
    : [emptyState("Nothing here", "No leads match these filters.")]));
}

function csvCell(v) { const s = String(v ?? ""); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }
function exportCsv() {
  const cols = ["status", "score", "source", "title", "company", "person", "handle", "email", "phone", "url", "profileUrl", "postedAt", "foundAt", "notes"];
  const rows = filteredPipeline().map((l) => cols.map((c) => csvCell(/At$/.test(c) && l[c] ? new Date(l[c]).toISOString() : l[c])).join(","));
  const blob = new Blob([[cols.join(","), ...rows].join("\n")], { type: "text/csv" });
  const a = el("a", { href: URL.createObjectURL(blob), download: `freelance-leads-${todayKey()}.csv` });
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

// ---------- Settings ----------
const list = (v) => v.split(",").map((s) => s.trim()).filter(Boolean);
function fillForm() {
  const f = $("#settingsForm");
  for (const k of ["runTime", "maxAgeDays", "minScore", "hunterKey", "yourName", "yourTitle", "pitch", "linkedinTemplate", "emailSubject", "emailTemplate", "dailyCap"]) f[k].value = settings[k] ?? "";
  for (const k of ["requireContractSignal", "requireSkillMatch", "notify"]) f[k].checked = !!settings[k];
  f.skills.value = settings.skills.join(", ");
  f.exclude.value = settings.exclude.join(", ");
  f.subreddits.value = settings.subreddits.join(", ");
  for (const k of Object.keys(settings.sources)) f[`src_${k}`].checked = !!settings.sources[k];
}

$("#settingsForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = e.target;
  const next = {
    ...settings,
    runTime: f.runTime.value || "08:00",
    maxAgeDays: Math.min(14, Math.max(1, +f.maxAgeDays.value || 3)),
    minScore: Math.max(0, +f.minScore.value || 0),
    requireContractSignal: f.requireContractSignal.checked,
    requireSkillMatch: f.requireSkillMatch.checked,
    notify: f.notify.checked,
    skills: list(f.skills.value), exclude: list(f.exclude.value), subreddits: list(f.subreddits.value),
    sources: Object.fromEntries(Object.keys(settings.sources).map((k) => [k, f[`src_${k}`].checked])),
    hunterKey: f.hunterKey.value.trim(), yourName: f.yourName.value.trim(), yourTitle: f.yourTitle.value.trim(),
    pitch: f.pitch.value.trim(), linkedinTemplate: f.linkedinTemplate.value, emailSubject: f.emailSubject.value,
    emailTemplate: f.emailTemplate.value, dailyCap: Math.max(1, +f.dailyCap.value || 20)
  };
  await saveSettings(next);
  await send({ type: "settingsChanged" });
  $("#saveStatus").textContent = `Settings saved. Next run at ${next.runTime}.`;
  setTimeout(() => ($("#saveStatus").textContent = ""), 4000);
});

// ---------- Tabs and wiring ----------
function showTab() {
  const tab = (location.hash.slice(1) || "today");
  for (const v of ["today", "pipeline", "settings"]) {
    $(`#view-${v}`).hidden = v !== tab;
    document.querySelector(`.tabs a[data-tab="${v}"]`).toggleAttribute("aria-current", v === tab);
    if (v === tab) document.querySelector(`.tabs a[data-tab="${v}"]`).setAttribute("aria-current", "page");
  }
  $("#pageTitle").textContent = { today: "Today's leads", pipeline: "Pipeline", settings: "Settings" }[tab] || "Today's leads";
}

function renderAll() {
  renderHeader();
  renderToday();
  renderPipeline();
}

async function load() {
  settings = await getSettings();
  leads = await getLeads();
  meta = await getMeta();
  runState = (await chrome.storage.local.get("runState")).runState || {};
  renderAll();
}

$("#runNow").addEventListener("click", async () => {
  try {
    const r = await send({ type: "runNow" });
    if (r?.skipped) toast("A run is already in progress.");
    else toast(r.added ? `${r.added} new lead${r.added === 1 ? "" : "s"} found.` : "No new leads this time.");
  } catch (e) { toast(e.message); }
});
["#search", "#statusFilter", "#sourceFilter", "#sortBy"].forEach((s) => $(s).addEventListener("input", renderPipeline));
$("#exportCsv").addEventListener("click", exportCsv);
window.addEventListener("hashchange", showTab);

// Re-render on data changes, but don't wipe a field the user is typing in.
chrome.storage.onChanged.addListener(async (changes) => {
  if (changes.settings) settings = await getSettings();
  if (changes.leads) leads = changes.leads.newValue || {};
  if (changes.meta) meta = changes.meta.newValue || {};
  if (changes.runState) runState = changes.runState.newValue || {};
  const active = document.activeElement;
  if (active && (active.classList.contains("notes") || active.classList.contains("company"))) { renderHeader(); return; }
  renderAll();
});

showTab();
await load();
fillForm();
send({ type: "clearBadge" }).catch(() => {});
setInterval(renderHeader, 60000);
