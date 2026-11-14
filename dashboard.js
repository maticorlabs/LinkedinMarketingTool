import "./li-rules.js";
import { getSettings, saveSettings, getMeta, todayKey, fillTemplate, safeUrl, STATUSES, STATUS_LABELS } from "./lib.js";
import * as store from "./store.js";
import { buildCsv, leadType, fmtDate, FOLDER } from "./export.js";

const R = globalThis.FLFRules;
const $ = (s) => document.querySelector(s);
let settings, meta = {}, leads = [], rejected = [], sweep = null, lastSweep = null, usage = null, runState = {};

const send = async (msg) => {
  const res = await chrome.runtime.sendMessage(msg);
  if (res && res.error) throw new Error(res.error);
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
  for (const k of kids.flat()) if (k != null && k !== false && k !== "") n.append(k instanceof Node ? k : String(k));
  return n;
}

let toastTimer;
function toast(text) {
  const t = $("#toast");
  t.textContent = text;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), 5000);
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
const sum = (o) => Object.values(o || {}).reduce((a, b) => a + b, 0);
const heat = (score) => (score >= 75 ? "var(--heat-hi)" : score >= 50 ? "var(--heat-mid)" : "var(--heat-lo)");
const waLink = (e164) => `https://wa.me/${String(e164).replace(/\D/g, "")}`;
const contactedToday = () => (meta.contactLog && meta.contactLog[todayKey()]) || 0;
const emailsOf = (l) => (l.contacts && l.contacts.emails && l.contacts.emails.length ? l.contacts.emails : l.email ? [{ value: l.email, kind: "" }] : []);
const phonesOf = (l) => (l.contacts && l.contacts.phones && l.contacts.phones.length ? l.contacts.phones : l.phone ? [{ intl: l.phone, e164: "", whatsapp: false }] : []);

async function copy(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
}

async function download(text, filename, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  try {
    await chrome.downloads.download({ url, filename, saveAs: false, conflictAction: "uniquify" });
  } catch {
    el("a", { href: url, download: filename.split("/").pop() }).click();
  }
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

async function markContacted(lead) {
  await send({ type: "updateLead", id: lead.id, patch: { status: "contacted", contactedAt: Date.now() } });
  const { count } = await send({ type: "logContact" });
  if (count > settings.dailyCap) toast(`That's ${count} contacts today, over your limit of ${settings.dailyCap}. Consider stopping for today.`);
}

// ---------- Lead card ----------
function badges(lead) {
  const r = lead.requirement || {};
  const b = [el("span", { class: `badge type-${lead.classification || "job-board"}` }, leadType(lead))];
  if (lead.clientType && lead.clientType !== "Unknown") b.push(el("span", { class: "badge" }, lead.clientType));
  if (lead.confidence && lead.classification !== "manual") b.push(el("span", { class: `badge conf-${lead.confidence}` }, `${lead.confidence} confidence`));
  for (const e of (r.engagement || []).slice(0, 4)) b.push(el("span", { class: "badge soft" }, e));
  for (const w of r.workMode || []) b.push(el("span", { class: "badge soft" }, w));
  if (lead.alsoPostedBy && lead.alsoPostedBy.length) b.push(el("span", { class: "badge soft", title: lead.alsoPostedBy.map((x) => x.name).join(", ") }, `Reposted by ${lead.alsoPostedBy.length}`));
  return el("div", { class: "badges" }, b);
}

function requirementLine(lead) {
  const r = lead.requirement || {};
  const parts = [
    r.duration && ["Duration", r.duration], r.rate && ["Rate", r.rate], r.location && ["Location", r.location],
    r.experience && ["Experience", r.experience], r.endClient && ["Client", r.endClient]
  ].filter(Boolean);
  const kids = parts.map(([k, v]) => el("span", {}, el("span", { class: "label" }, `${k} `), v));
  if (r.limits && r.limits.length) kids.push(el("span", { class: "warn" }, `⚠ ${r.limits.join(", ")}`));
  return kids.length ? el("div", { class: "req" }, kids) : null;
}

function contactBlock(lead) {
  const box = el("div", { class: "contact" });
  for (const e of emailsOf(lead)) {
    box.append(el("span", {}, el("span", { class: "label" }, "Email "), el("a", { href: `mailto:${e.value}` }, e.value),
      e.kind === "free" ? el("span", { class: "label" }, " (personal)") : "",
      lead.emailSource === "Hunter.io" && e.value === lead.email ? el("span", { class: "label" }, ` (Hunter.io${lead.emailConfidence != null ? `, ${lead.emailConfidence}%` : ""})`) : ""));
  }
  for (const p of phonesOf(lead)) {
    const tel = p.e164 || String(p.intl || "").replace(/[^\d+]/g, "");
    box.append(el("span", {}, el("span", { class: "label" }, p.whatsapp ? "WhatsApp " : "Phone "), el("a", { href: `tel:${tel}` }, p.intl || p.raw),
      p.e164 ? el("a", { class: "wa", href: waLink(p.e164), target: "_blank", rel: "noopener", title: p.whatsapp ? "The post asks for WhatsApp" : "Try WhatsApp" }, p.whatsapp ? " · open WhatsApp" : " · WhatsApp?") : ""));
  }
  for (const l of ((lead.contacts && lead.contacts.links) || []).filter((x) => !/^(?:person|company)$/.test(x.kind)).slice(0, 4)) {
    const u = safeUrl(l.url);
    if (u) box.append(el("span", {}, el("span", { class: "label" }, `${l.kind} `), el("a", { href: u, target: "_blank", rel: "noopener" }, l.text || u.replace(/^https?:\/\//, "").slice(0, 48))));
  }
  if (lead.contacts && lead.contacts.preferred) box.append(el("span", { class: "label" }, `Preferred: ${lead.contacts.preferred}`));
  return box.childNodes.length ? box : null;
}

function leadRow(lead, opts = {}) {
  const url = safeUrl(lead.url);
  const profile = safeUrl(lead.profileUrl);
  const who = [lead.person || lead.handle, lead.headline || lead.company, lead.source,
    lead.postedAt ? `posted ${ago(lead.postedAt)}` : `saved ${ago(lead.foundAt)}`].filter(Boolean).join(" · ");

  const snippet = el("p", { class: "snippet", title: "Click to expand" }, lead.text || lead.snippet || "");
  snippet.addEventListener("click", () => snippet.classList.toggle("open"));

  const why = lead.reasons && lead.reasons.length
    ? el("details", { class: "why" }, el("summary", {}, "Why the filter picked this"), el("ul", {}, lead.reasons.map((r) => el("li", {}, r))))
    : null;

  const findBtn = el("button", { class: "btn small", type: "button" }, emailsOf(lead).length ? "Look up email again" : "Find email");
  findBtn.addEventListener("click", async () => {
    findBtn.disabled = true; findBtn.textContent = "Looking up…";
    try { const r = await send({ type: "findEmail", id: lead.id }); toast(`Found ${r.email}`); }
    catch (e) { toast(e.message); findBtn.disabled = false; findBtn.textContent = "Find email"; }
  });

  const companyInput = el("input", { class: "company", type: "text", placeholder: "Company or domain", value: lead.companyDomain || lead.company || "", "aria-label": "Company or domain" });
  companyInput.addEventListener("change", () => {
    const v = companyInput.value.trim();
    send({ type: "updateLead", id: lead.id, patch: /^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(v) ? { companyDomain: v } : { company: v } });
  });

  const noteBtn = el("button", { class: "btn small", type: "button" }, profile ? "Copy note, open profile" : "Copy LinkedIn note");
  noteBtn.addEventListener("click", async () => {
    let note = fillTemplate(settings.linkedinTemplate, lead, settings);
    const long = note.length > 300;
    if (long) note = note.slice(0, 299).replace(/\s+\S*$/, "") + "…";
    const ok = await copy(note);
    if (profile) window.open(profile, "_blank", "noopener");
    toast(ok ? `Note copied${long ? " (shortened to 300 characters)" : ""}. Paste it into the Connect or Message box, then mark the lead as contacted.` : "Couldn't copy. Check clipboard permissions.");
  });

  const firstEmail = emailsOf(lead)[0];
  const emailBtn = el("button", { class: "btn small", type: "button" }, firstEmail ? "Draft email" : "Copy email text");
  emailBtn.addEventListener("click", async () => {
    const subject = fillTemplate(settings.emailSubject, lead, settings);
    const body = fillTemplate(settings.emailTemplate, lead, settings);
    if (firstEmail) {
      window.open(`mailto:${firstEmail.value}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`, "_blank");
      toast("Email draft opened in your mail app. Mark the lead as contacted once you send it.");
    } else {
      const ok = await copy(`${subject}\n\n${body}`);
      toast(ok ? "Email text copied. Reply on the post, or find an email first." : "Couldn't copy.");
    }
  });

  const status = el("select", { "aria-label": "Status" }, STATUSES.map((s) => el("option", { value: s, selected: s === lead.status }, STATUS_LABELS[s])));
  status.addEventListener("change", async () => {
    if (status.value === "contacted" && lead.status !== "contacted") return markContacted(lead);
    await send({ type: "updateLead", id: lead.id, patch: { status: status.value } });
  });

  const follow = el("input", { type: "date", class: "followup", "aria-label": "Next follow-up", title: "Next follow-up",
    value: lead.nextFollowUpAt ? fmtDate(lead.nextFollowUpAt, true) : "" });
  follow.addEventListener("change", () => {
    const v = follow.value ? new Date(`${follow.value}T09:00:00`).getTime() : null;
    send({ type: "updateLead", id: lead.id, patch: { nextFollowUpAt: v } });
  });

  const notes = el("textarea", { class: "notes", rows: "1", placeholder: "Notes", "aria-label": "Notes" });
  notes.value = lead.notes || "";
  notes.addEventListener("change", () => send({ type: "updateLead", id: lead.id, patch: { notes: notes.value } }));

  const reviewBtns = [];
  if (lead.classification === "review") {
    reviewBtns.push(el("button", { class: "btn small primary", type: "button", onclick: async () => {
      await send({ type: "updateLead", id: lead.id, patch: { classification: "employer", reasons: (lead.reasons || []).concat("Approved by you") } });
      toast("Approved. It's now in your leads and the Excel Leads sheet.");
    } }, "Approve"));
  }
  if (lead.source === "LinkedIn" && lead.channel !== "profile") {
    reviewBtns.push(el("button", { class: "btn small", type: "button", onclick: async () => {
      await send({ type: "lead:notEmployer", id: lead.id });
      toast("Removed and kept as an example of what not to save.");
    } }, lead.classification === "review" ? "Reject" : "Not an employer"));
  }

  return el("article", { class: `lead${lead.status === "dismissed" ? " dim" : ""}`, style: `--heat:${heat(lead.score || 0)}` },
    el("div", {},
      el("h3", {}, url ? el("a", { href: url, target: "_blank", rel: "noopener" }, lead.title || "Untitled") : (lead.title || "Untitled")),
      el("p", { class: "who" }, who)),
    el("div", { class: "score", title: "Match score" }, el("b", {}, lead.score ?? 0), el("span", {}, "score")),
    badges(lead),
    requirementLine(lead),
    contactBlock(lead),
    lead.matched && lead.matched.length ? el("div", { class: "chips" }, lead.matched.slice(0, 8).map((m) => el("span", { class: "chip" }, m))) : null,
    snippet,
    why,
    el("div", { class: "actions" },
      url ? el("a", { class: "btn small", href: url, target: "_blank", rel: "noopener" }, "Open post") : null,
      profile ? el("a", { class: "btn small", href: profile, target: "_blank", rel: "noopener" }, "Profile") : null,
      ...reviewBtns,
      opts.compact ? null : [companyInput, findBtn, noteBtn, emailBtn],
      el("span", { class: "spacer" }), follow, status),
    opts.compact ? null : notes);
}

function emptyState(title, text) {
  return el("div", { class: "empty" }, el("h2", {}, title), el("p", {}, text));
}

// ---------- Header ----------
function renderHeader() {
  const s = sweep && (sweep.status === "running" || sweep.status === "waiting") ? sweep : null;
  let info;
  if (s) info = `Sweep running: search ${s.index + 1} of ${s.queries.length}, ${s.stats.added} new leads so far.`;
  else if (lastSweep) info = `Last sweep ${ago(lastSweep.finishedAt || lastSweep.startedAt)}: ${lastSweep.stats ? lastSweep.stats.added : 0} new leads. ${leads.length} leads saved.`;
  else info = `${leads.length} leads saved. No sweep yet.`;
  $("#runInfo").textContent = info;
  const c = contactedToday();
  const cap = $("#capInfo");
  cap.textContent = `${c} of ${settings.dailyCap} contacted today`;
  cap.classList.toggle("over", c > settings.dailyCap);
}

// ---------- LinkedIn tab ----------
function statusWord(s) {
  return { finished: "Last sweep finished", stopped: "Last sweep stopped", blocked: "Last sweep stopped (LinkedIn needs you)" }[s.status] || "Last sweep";
}

function renderSweep() {
  const s = sweep;
  const active = s && (s.status === "running" || s.status === "waiting");
  $("#sweepStart").hidden = !!active;
  $("#sweepStop").hidden = !active;
  $("#sweepProgress").hidden = !active;
  if (active) {
    const total = s.queries.length;
    const cur = s.queries[s.index];
    $("#sweepStatus").textContent = s.status === "waiting"
      ? `Pausing before search ${s.index + 1} of ${total}…`
      : `Search ${s.index + 1} of ${total}: ${cur ? cur.label : ""}`;
    $("#sweepBar").style.width = `${Math.round((s.index / total) * 100)}%`;
    const st = s.stats;
    $("#sweepDetail").textContent = `${st.postsRead} posts read · ${st.added} new leads (${st.withEmail} with email, ${st.withPhone} with phone) · ${st.review} need review · ${sum(st.rejected)} skipped`;
  } else {
    const last = s || lastSweep;
    $("#sweepStatus").textContent = last ? `${statusWord(last)} ${ago(last.finishedAt || last.startedAt)}.` : "No sweep has run yet.";
    $("#sweepDetail").textContent = last ? last.message || "" : "Press Start to search LinkedIn for fresh contract and freelance posts.";
  }
  $("#sweepUsage").textContent = usage
    ? `Today: ${usage.sweeps} of ${settings.li.maxSweepsPerDay} sweeps, ${usage.queries} of ${settings.li.maxQueriesPerDay} searches, ${usage.posts} posts read.`
    : "";
  const ex = meta.lastExport;
  if (ex) {
    const parts = (ex.results || []).map((r) => r.error ? `${r.kind}: failed (${r.error})` : r.skipped ? `${r.kind}: nothing new today` : `${r.filename.split("/").pop()} (${r.count} leads)`);
    $("#exportStatus").textContent = `Last saved ${ago(ex.at)}: ${parts.join(", ")}.`;
  }
}

function renderReview() {
  const list = leads.filter((l) => l.classification === "review" && l.status === "new");
  $("#reviewCount").textContent = list.length ? `(${list.length})` : "";
  $("#reviewList").replaceChildren(...(list.length
    ? list.slice(0, 100).map((l) => leadRow(l, { compact: true }))
    : [emptyState("Nothing to review", "Posts with mixed signals show up here after a sweep.")]));
}

function renderRejected() {
  const reasonSel = $("#rejectedReason");
  const current = reasonSel.value;
  const reasons = [...new Set(rejected.map((r) => r.reason))];
  reasonSel.replaceChildren(el("option", { value: "all" }, `All reasons (${rejected.length})`),
    ...reasons.map((r) => el("option", { value: r, selected: r === current }, `${(R.REASONS[r] || (r === "user" ? "Marked by you" : r))} (${rejected.filter((x) => x.reason === r).length})`)));
  $("#rejectedCount").textContent = rejected.length ? `(${rejected.length})` : "";
  if (!$("#rejectedBlock").open) return;
  const q = $("#rejectedSearch").value.trim().toLowerCase();
  const list = rejected
    .filter((r) => reasonSel.value === "all" || r.reason === reasonSel.value)
    .filter((r) => !q || `${r.text} ${(r.author && r.author.name) || ""} ${(r.author && r.author.headline) || ""}`.toLowerCase().includes(q))
    .slice(0, 150);
  $("#rejectedList").replaceChildren(...(list.length ? list.map(rejectedRow) : [emptyState("Nothing here", "No rejected posts match.")]));
}

function rejectedRow(r) {
  const url = safeUrl(r.postUrl);
  const text = el("p", { class: "snippet", title: "Click to expand" }, r.text || r.snippet || "");
  text.addEventListener("click", () => text.classList.toggle("open"));
  const btn = el("button", { class: "btn small", type: "button" }, "Actually a lead");
  btn.addEventListener("click", async () => {
    btn.disabled = true;
    try { await send({ type: "rejected:restore", id: r.id }); toast("Saved as a lead. Thanks: this example helps tune the filter."); }
    catch (e) { toast(e.message); btn.disabled = false; }
  });
  return el("article", { class: "rejected" },
    el("div", { class: "rej-head" },
      el("span", { class: "badge" }, r.reasonText || r.reason),
      el("span", { class: "muted small" }, [r.author && r.author.name, r.author && r.author.headline, r.query, ago(r.at)].filter(Boolean).join(" · "))),
    text,
    el("div", { class: "actions" }, url ? el("a", { class: "btn small", href: url, target: "_blank", rel: "noopener" }, "Open post") : null, btn));
}

function renderQueries() {
  const off = new Set(settings.li.disabledQueries || []);
  const groups = {};
  for (const q of R.QUERIES) (groups[q.group] = groups[q.group] || []).push(q);
  $("#queryList").replaceChildren(...Object.entries(groups).map(([g, qs]) => el("div", { class: "query-group" },
    el("h3", {}, g === "Intent" ? "Hiring intent (any stack)" : "By technology"),
    qs.map((q) => el("label", { class: "check query" },
      el("input", { type: "checkbox", name: `q_${q.id}`, checked: !off.has(q.id) }),
      el("span", {}, q.label, el("code", {}, q.q)))))));
}

function fillLiForm() {
  const f = $("#liForm");
  const li = settings.li;
  for (const k of ["includeRecruiters", "skipFullTimeOnly", "remoteOnly", "saveReview", "autoSaveBrowsing", "showSkipped", "autoExport", "closeWindowWhenDone"]) f[k].checked = !!li[k];
  for (const k of ["queriesPerSweep", "maxSweepsPerDay", "maxQueriesPerDay", "maxScrollsPerQuery", "maxPostsPerQuery"]) f[k].value = li[k];
  f.datePosted.value = li.datePosted;
  f.customQueries.value = (li.customQueries || []).join("\n");
  f.scheduleEnabled.checked = !!li.schedule.enabled;
  f.scheduleTimes.value = (li.schedule.times || []).join(", ");
  renderQueries();
}

const clamp = (v, lo, hi, d) => Math.min(hi, Math.max(lo, Number.isFinite(+v) && v !== "" ? +v : d));

$("#liForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = e.target;
  const times = f.scheduleTimes.value.split(",").map((t) => t.trim()).filter((t) => /^\d{1,2}:\d{2}$/.test(t));
  const li = {
    ...settings.li,
    datePosted: f.datePosted.value,
    includeRecruiters: f.includeRecruiters.checked,
    skipFullTimeOnly: f.skipFullTimeOnly.checked,
    remoteOnly: f.remoteOnly.checked,
    saveReview: f.saveReview.checked,
    autoSaveBrowsing: f.autoSaveBrowsing.checked,
    showSkipped: f.showSkipped.checked,
    autoExport: f.autoExport.checked,
    closeWindowWhenDone: f.closeWindowWhenDone.checked,
    queriesPerSweep: clamp(f.queriesPerSweep.value, 1, 30, 15),
    maxSweepsPerDay: clamp(f.maxSweepsPerDay.value, 1, 6, 2),
    maxQueriesPerDay: clamp(f.maxQueriesPerDay.value, 1, 100, 40),
    maxScrollsPerQuery: clamp(f.maxScrollsPerQuery.value, 1, 20, 8),
    maxPostsPerQuery: clamp(f.maxPostsPerQuery.value, 10, 150, 50),
    customQueries: f.customQueries.value.split("\n").map((s) => s.trim()).filter(Boolean),
    disabledQueries: R.QUERIES.filter((q) => !f[`q_${q.id}`].checked).map((q) => q.id),
    schedule: { enabled: f.scheduleEnabled.checked && times.length > 0, times: times.length ? times : ["09:00", "15:00"] }
  };
  await saveSettings({ ...settings, li });
  await send({ type: "settingsChanged" });
  $("#liSaveStatus").textContent = li.schedule.enabled ? `Saved. Sweeps will run at ${li.schedule.times.join(" and ")}.` : "Saved.";
  setTimeout(() => ($("#liSaveStatus").textContent = ""), 4000);
});

// ---------- Today and pipeline ----------
function renderToday() {
  const parts = [];
  const last = lastSweep;
  if (last && last.stats && todayKey(new Date(last.startedAt)) === todayKey()) {
    parts.push(el("span", {}, `LinkedIn: ${last.stats.added} new of ${last.stats.postsRead} posts read`));
  }
  for (const [name, s] of Object.entries(meta.lastRunDate === todayKey() ? meta.lastRunStats || {} : {})) {
    parts.push(s.error ? el("span", { class: "err", title: s.error }, `${name}: couldn't load`) : el("span", {}, `${name}: ${s.added} new of ${s.fetched}`));
  }
  $("#sourceStats").replaceChildren(...parts);
  const today = todayKey();
  const list = leads
    .filter((l) => l.status === "new" && l.classification !== "review" && todayKey(new Date(l.foundAt)) === today)
    .sort((a, b) => (b.score || 0) - (a.score || 0));
  $("#todayList").replaceChildren(...(list.length ? list.map((l) => leadRow(l))
    : [emptyState("No new leads today yet", "Start a LinkedIn sweep from the LinkedIn tab, or browse LinkedIn: clear employer posts are saved as you scroll.")]));
}

function filteredPipeline() {
  const q = $("#search").value.trim().toLowerCase();
  const st = $("#statusFilter").value;
  const type = $("#typeFilter").value;
  const contact = $("#contactFilter").value;
  const src = $("#sourceFilter").value;
  const sort = $("#sortBy").value;
  return leads
    .filter((l) => st === "all" || (st === "active" ? l.status !== "dismissed" : l.status === st))
    .filter((l) => type === "all" || (type === "job-board" ? !["employer", "review", "manual"].includes(l.classification) : l.classification === type))
    .filter((l) => {
      if (contact === "all") return true;
      const e = emailsOf(l).length, p = phonesOf(l).length, w = (l.contacts && l.contacts.whatsapp && l.contacts.whatsapp.length) || 0;
      return contact === "email" ? e > 0 : contact === "phone" ? p > 0 : contact === "whatsapp" ? w > 0 : !e && !p;
    })
    .filter((l) => src === "all" || (l.sourceKey || l.source) === src)
    .filter((l) => !q || [l.title, l.company, l.person, l.handle, l.headline, l.notes, l.text || l.snippet, l.email].join(" ").toLowerCase().includes(q))
    .sort((a, b) => sort === "score" ? (b.score || 0) - (a.score || 0) || b.foundAt - a.foundAt
      : sort === "followup" ? (a.nextFollowUpAt || Infinity) - (b.nextFollowUpAt || Infinity)
        : b.foundAt - a.foundAt);
}

function renderPipeline() {
  const sel = $("#sourceFilter");
  const current = sel.value;
  const sources = [...new Set(leads.map((l) => l.sourceKey || l.source))].filter(Boolean).sort();
  sel.replaceChildren(el("option", { value: "all" }, "All sources"), ...sources.map((s) => el("option", { value: s, selected: s === current }, s)));
  const list = filteredPipeline();
  $("#pipelineCount").textContent = `${list.length} lead${list.length === 1 ? "" : "s"}${list.length > 300 ? " (showing the first 300)" : ""}.`;
  $("#pipelineList").replaceChildren(...(list.length ? list.slice(0, 300).map((l) => leadRow(l))
    : [emptyState("Nothing here", "No leads match these filters.")]));
}

function stamp() {
  const d = new Date();
  return `${todayKey(d)}-${String(d.getHours()).padStart(2, "0")}${String(d.getMinutes()).padStart(2, "0")}`;
}

$("#exportCsv").addEventListener("click", () => download(buildCsv(filteredPipeline()), `${FOLDER}/LinkedIn-Leads-${stamp()}.csv`, "text/csv"));
$("#exportCsvAll").addEventListener("click", () => download(buildCsv(leads.filter((l) => l.status !== "dismissed")), `${FOLDER}/LinkedIn-Leads-${stamp()}.csv`, "text/csv"));
$("#exportXlsx").addEventListener("click", async () => {
  const b = $("#exportXlsx");
  b.disabled = true; b.textContent = "Saving…";
  try {
    const { results } = await send({ type: "export:run", kinds: ["master", "daily"] });
    const err = results.find((r) => r.error);
    const copyFile = results.find((r) => r.fallback);
    toast(err ? `Export failed: ${err.error}` : copyFile ? `LinkedIn-Leads.xlsx is open in Excel, so a copy was saved as ${copyFile.filename}.` : `Saved ${results.filter((r) => r.ok).map((r) => r.filename).join(" and ")} in Downloads.`);
  } catch (e) { toast(e.message); }
  b.disabled = false; b.textContent = "Update Excel now";
});

$("#sweepStart").addEventListener("click", async () => {
  try {
    const r = await send({ type: "sweep:start" });
    if (r && r.error) toast(r.error);
    else toast("Sweep started in a separate window. You can keep working; leave that window open.");
  } catch (e) { toast(e.message); }
  refreshSweep();
});
$("#sweepStop").addEventListener("click", async () => { await send({ type: "sweep:stop" }).catch((e) => toast(e.message)); refreshSweep(); });

// ---------- Settings tab ----------
const csv = (v) => v.split(",").map((s) => s.trim()).filter(Boolean);
function fillForm() {
  const f = $("#settingsForm");
  for (const k of ["runTime", "maxAgeDays", "minScore", "hunterKey", "yourName", "yourTitle", "pitch", "linkedinTemplate", "emailSubject", "emailTemplate", "dailyCap"]) f[k].value = settings[k] ?? "";
  f.notify.checked = !!settings.notify;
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
    maxAgeDays: clamp(f.maxAgeDays.value, 1, 14, 3),
    minScore: Math.max(0, +f.minScore.value || 0),
    notify: f.notify.checked,
    skills: csv(f.skills.value), exclude: csv(f.exclude.value), subreddits: csv(f.subreddits.value),
    sources: Object.fromEntries(Object.keys(settings.sources).map((k) => [k, f[`src_${k}`].checked])),
    hunterKey: f.hunterKey.value.trim(), yourName: f.yourName.value.trim(), yourTitle: f.yourTitle.value.trim(),
    pitch: f.pitch.value.trim(), linkedinTemplate: f.linkedinTemplate.value, emailSubject: f.emailSubject.value,
    emailTemplate: f.emailTemplate.value, dailyCap: Math.max(1, +f.dailyCap.value || 20)
  };
  await saveSettings(next);
  await send({ type: "settingsChanged" });
  $("#saveStatus").textContent = "Settings saved.";
  setTimeout(() => ($("#saveStatus").textContent = ""), 4000);
});

$("#runNow").addEventListener("click", async () => {
  try {
    const r = await send({ type: "runNow" });
    toast(r.off ? "All job boards are switched off. Tick at least one and save first." : r.skipped ? "A job-board check is already running." : `${r.added} new job-board lead${r.added === 1 ? "" : "s"}.`);
  } catch (e) { toast(e.message); }
});

// ---------- Tabs, loading, live updates ----------
const TITLES = { linkedin: "LinkedIn", today: "Today's leads", pipeline: "Pipeline", settings: "Settings" };
function showTab() {
  const tab = TITLES[location.hash.slice(1)] ? location.hash.slice(1) : "linkedin";
  for (const v of Object.keys(TITLES)) {
    $(`#view-${v}`).hidden = v !== tab;
    const a = document.querySelector(`.tabs a[data-tab="${v}"]`);
    if (v === tab) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
  }
  $("#pageTitle").textContent = TITLES[tab];
}

function editing() {
  const a = document.activeElement;
  return !!(a && a.closest && a.closest(".lead") && /^(?:INPUT|TEXTAREA|SELECT)$/.test(a.tagName));
}

function renderAll() {
  renderHeader();
  renderSweep();
  if (editing()) return;
  renderReview();
  renderRejected();
  renderToday();
  renderPipeline();
}

async function loadLeads() {
  [leads, rejected, lastSweep] = await Promise.all([store.getLeads(), store.listRejected(), store.listSweeps(1).then((s) => s[0] || null)]);
}

async function refreshSweep() {
  const r = await send({ type: "sweep:state" }).catch(() => null);
  if (r) { sweep = r.state; usage = r.usage; }
  renderHeader();
  renderSweep();
}

let reloadTimer = null;
store.onChange(() => {
  clearTimeout(reloadTimer);
  reloadTimer = setTimeout(async () => { await loadLeads(); renderAll(); }, 300);
});

chrome.storage.onChanged.addListener(async (changes, area) => {
  if (area === "session" && changes.sweep) { sweep = changes.sweep.newValue || null; refreshSweep(); return; }
  if (area !== "local") return;
  if (changes.settings) settings = await getSettings();
  if (changes.meta) meta = changes.meta.newValue || {};
  if (changes.runState) runState = changes.runState.newValue || {};
  renderHeader();
  renderSweep();
});

["#search", "#statusFilter", "#typeFilter", "#contactFilter", "#sourceFilter", "#sortBy"].forEach((s) => $(s).addEventListener("input", renderPipeline));
["#rejectedReason", "#rejectedSearch"].forEach((s) => $(s).addEventListener("input", renderRejected));
$("#rejectedBlock").addEventListener("toggle", renderRejected);
window.addEventListener("hashchange", showTab);

const statusSel = $("#statusFilter");
for (const s of STATUSES) statusSel.append(el("option", { value: s }, STATUS_LABELS[s]));

showTab();
settings = await getSettings();
meta = await getMeta();
await loadLeads();
fillForm();
fillLiForm();
await refreshSweep();
renderAll();
send({ type: "clearBadge" }).catch(() => {});
setInterval(() => { renderHeader(); renderSweep(); }, 30000);
