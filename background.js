import "./vendor/libphonenumber-min.js";
import "./li-rules.js";
import {
  getSettings, saveSettings, getMeta, saveMeta, todayKey, stripHtml, scoreLead, extractContacts, splitName
} from "./lib.js";
import * as store from "./store.js";
import { processPosts, saveManual, saveProfile, restoreRejected, markNotEmployer } from "./leads.js";
import {
  startSweep, stopSweep, getSweepState, onSweepTabReady, isSweepTab, onNextAlarm, onWindowRemoved,
  resumeIfNeeded, scheduleSweeps, onScheduleAlarm, configureSweep, todayUsage, ALARM_NEXT, ALARM_SCHEDULE
} from "./sweep.js";
import { exportFiles } from "./exporter.js";

const ALARM = "dailyRun";
const DAY = 86400000;
const REASON_TEXT = Object.assign({}, globalThis.FLFRules.REASONS, { user: "You marked it as not an employer" });

// Serialize read-modify-write work on the lead store.
let lock = Promise.resolve();
function withLock(fn) { const p = lock.then(fn, fn); lock = p.catch(() => {}); return p; }

// ---------- Startup ----------
async function startup() {
  try { await store.migrateFromStorage(); } catch (e) { console.warn("Lead migration failed", e); }
  await schedule();
  await scheduleSweeps();
  await resumeIfNeeded();
}

chrome.runtime.onInstalled.addListener(async (details) => {
  const s = await getSettings();
  await saveSettings(s);
  await startup();
  if (details.reason === "install") chrome.tabs.create({ url: chrome.runtime.getURL("dashboard.html#linkedin") });
});
chrome.runtime.onStartup.addListener(async () => { await startup(); catchUp(); });
store.migrateFromStorage().catch(() => {});

chrome.alarms.onAlarm.addListener((a) => {
  if (a.name === ALARM) runDaily("schedule");
  else if (a.name === ALARM_NEXT) onNextAlarm();
  else if (a.name === ALARM_SCHEDULE) onScheduleAlarm();
});
chrome.tabs.onUpdated.addListener((tabId, info) => { if (info.status === "complete") onSweepTabReady(tabId); });
chrome.windows.onRemoved.addListener((windowId) => { onWindowRemoved(windowId); });

// ---------- After a sweep ----------
configureSweep({
  onFinished: async (s, { blocked }) => {
    const settings = await getSettings();
    let exportNote = "";
    if (settings.li.autoExport && (s.stats.added || s.stats.merged)) {
      const res = await exportFiles(["master", "daily"], REASON_TEXT).catch((e) => [{ error: e.message }]);
      const err = res.find((r) => r.error);
      const copy = res.find((r) => r.fallback);
      exportNote = err ? ` Excel export failed: ${err.error}.` : copy ? ` LinkedIn-Leads.xlsx was open, so a copy was saved as ${copy.filename}.` : " Excel files updated in Downloads/LeadFinder.";
    }
    await store.pruneLeads(Date.now() - 90 * DAY).catch(() => {});
    await store.pruneSeen(Date.now() - 7 * DAY).catch(() => {});
    if (s.stats.added) {
      chrome.action.setBadgeBackgroundColor({ color: "#0F6E62" });
      chrome.action.setBadgeText({ text: String(s.stats.added) });
    }
    if (settings.notify || blocked) {
      chrome.notifications.create(`${blocked ? "sweep-block" : "sweep"}-${Date.now()}`, {
        type: "basic", iconUrl: "icons/icon128.png",
        title: blocked ? "LinkedIn sweep stopped: LinkedIn needs you" : s.status === "finished" ? "LinkedIn sweep finished" : "LinkedIn sweep stopped",
        message: (s.message + exportNote).slice(0, 400),
        priority: blocked ? 2 : 0
      });
    }
  }
});

chrome.notifications.onClicked.addListener(async (id) => {
  if (id.startsWith("sweep-block")) {
    const s = await getSweepState();
    if (s && s.windowId) { try { await chrome.windows.update(s.windowId, { focused: true, state: "normal" }); return; } catch { /* closed */ } }
  }
  chrome.tabs.create({ url: chrome.runtime.getURL("dashboard.html") });
});

// ---------- Job boards (switched off by default in v1.1) ----------
async function schedule(settings) {
  const s = settings || await getSettings();
  await chrome.alarms.clear(ALARM);
  if (!Object.values(s.sources || {}).some(Boolean)) return;
  const [h, m] = String(s.runTime || "08:00").split(":").map(Number);
  const next = new Date();
  next.setHours(h || 0, m || 0, 0, 0);
  if (next.getTime() <= Date.now() + 5000) next.setDate(next.getDate() + 1);
  await chrome.alarms.create(ALARM, { when: next.getTime() }); // one-shot, re-armed after each run (DST-safe)
}

async function catchUp() {
  const s = await getSettings();
  if (!Object.values(s.sources || {}).some(Boolean)) return;
  const meta = await getMeta();
  const [h, m] = s.runTime.split(":").map(Number);
  const due = new Date(); due.setHours(h, m, 0, 0);
  if (meta.lastRunDate !== todayKey() && Date.now() >= due.getTime()) runDaily("catch-up");
}

async function getJson(url) {
  const r = await fetch(url, { headers: { Accept: "application/json" } });
  if (!r.ok) throw new Error(`${new URL(url).hostname} returned ${r.status}`);
  return r.json();
}

async function fetchRemoteOK() {
  const data = await getJson("https://remoteok.com/api");
  return data.filter((j) => j && j.id && j.position).map((j) => {
    const desc = stripHtml(j.description || "");
    return {
      id: `remoteok:${j.id}`, sourceKey: "RemoteOK", source: "RemoteOK",
      title: j.position, company: j.company || "", url: j.url || `https://remoteok.com/remote-jobs/${j.id}`,
      snippet: desc.slice(0, 500), postedAt: j.epoch ? j.epoch * 1000 : Date.parse(j.date) || Date.now(),
      text: `${j.position} ${(j.tags || []).join(" ")} ${desc}`
    };
  });
}

async function fetchRemotive() {
  const data = await getJson("https://remotive.com/api/remote-jobs?category=software-dev&limit=150");
  return (data.jobs || []).map((j) => {
    const desc = stripHtml(j.description || "");
    const type = String(j.job_type || "").replace("_", " ");
    return {
      id: `remotive:${j.id}`, sourceKey: "Remotive", source: "Remotive",
      title: j.title, company: j.company_name || "", url: j.url,
      snippet: desc.slice(0, 500), postedAt: Date.parse(j.publication_date) || Date.now(),
      text: `${j.title} ${type} ${(j.tags || []).join(" ")} ${desc}`,
      inherentContract: /contract|freelance/i.test(j.job_type || "")
    };
  });
}

async function fetchReddit(settings) {
  const out = [];
  const errors = [];
  for (const sub of settings.subreddits || []) {
    const name = sub.replace(/^r\//i, "").trim();
    if (!name) continue;
    try {
      const data = await getJson(`https://www.reddit.com/r/${encodeURIComponent(name)}/new.json?limit=100&raw_json=1`);
      for (const c of data?.data?.children || []) {
        const p = c.data;
        const hiring = /\[\s*hiring\s*\]/i.test(p.title) || /hiring/i.test(p.link_flair_text || "");
        if (!hiring) continue;
        const body = p.selftext || "";
        out.push({
          id: `reddit:${p.id}`, sourceKey: "Reddit", source: `Reddit r/${name}`,
          title: p.title, company: "", handle: `u/${p.author}`,
          profileUrl: `https://www.reddit.com/user/${p.author}`,
          url: `https://www.reddit.com${p.permalink}`,
          snippet: body.slice(0, 500), postedAt: p.created_utc * 1000,
          text: `${p.title} ${body}`, inherentContract: true
        });
      }
    } catch (e) { errors.push(`r/${name}: ${e.message}`); }
  }
  if (!out.length && errors.length) throw new Error(errors.join("; "));
  return out;
}

async function fetchHN() {
  const search = await getJson("https://hn.algolia.com/api/v1/search_by_date?tags=story,author_whoishiring&hitsPerPage=8");
  const hit = (search.hits || []).find((h) => /who is hiring/i.test(h.title));
  if (!hit) return [];
  const item = await getJson(`https://hn.algolia.com/api/v1/items/${hit.objectID}`);
  const out = [];
  for (const c of item.children || []) {
    if (!c.text || !c.author) continue;
    const firstLine = stripHtml(c.text.split(/<p>/i)[0]).slice(0, 160);
    const body = stripHtml(c.text);
    out.push({
      id: `hn:${c.id}`, sourceKey: "Hacker News", source: "HN Who's Hiring",
      title: firstLine, company: firstLine.split("|")[0].trim().slice(0, 80),
      handle: c.author, profileUrl: `https://news.ycombinator.com/user?id=${c.author}`,
      url: `https://news.ycombinator.com/item?id=${c.id}`,
      snippet: body.slice(0, 500), postedAt: (c.created_at_i || 0) * 1000, text: body
    });
  }
  return out;
}

const FETCHERS = {
  remoteok: ["RemoteOK", fetchRemoteOK],
  remotive: ["Remotive", fetchRemotive],
  reddit: ["Reddit", fetchReddit],
  hn: ["Hacker News", fetchHN]
};

const dupKey = (l) => `${l.title || ""}|${l.company || ""}`.toLowerCase().replace(/[^a-z0-9|]/g, "");

let running = false;
async function runDaily(trigger) {
  if (running) return { skipped: true };
  const s = await getSettings();
  const active = Object.entries(FETCHERS).filter(([k]) => s.sources[k]).map(([, v]) => v);
  if (!active.length) return { added: 0, stats: {}, off: true };
  running = true;
  await chrome.storage.local.set({ runState: { running: true, startedAt: Date.now() } });
  try {
    const stats = {};
    const results = await Promise.allSettled(active.map(([, fn]) => fn(s)));
    const candidates = [];
    results.forEach((r, i) => {
      const name = active[i][0];
      if (r.status === "fulfilled") { candidates.push(...r.value); stats[name] = { fetched: r.value.length, added: 0 }; }
      else stats[name] = { error: String(r.reason?.message || r.reason) };
    });

    const cutoff = Date.now() - s.maxAgeDays * DAY;
    const added = await withLock(async () => {
      const existing = await store.getLeads();
      const ids = new Set(existing.map((l) => l.id));
      const seenDup = new Set(existing.map(dupKey));
      const fresh = [];
      for (const c of candidates) {
        if (ids.has(c.id) || (c.postedAt && c.postedAt < cutoff)) continue;
        const k = dupKey(c);
        if (c.company && seenDup.has(k)) continue;
        const sc = scoreLead(c.text, s, { inherentContract: c.inherentContract });
        if (sc.excluded) continue;
        if (s.requireContractSignal && !sc.contract) continue;
        if (s.requireSkillMatch && !sc.matched.length) continue;
        if (sc.score < s.minScore) continue;
        const contacts = extractContacts(c.text);
        const { text, inherentContract, ...rest } = c;
        fresh.push({
          ...rest, score: sc.score, matched: sc.matched, classification: "job-board",
          email: contacts.emails[0] || "", emailSource: contacts.emails[0] ? "post" : "",
          phone: contacts.phones[0] || "", status: "new", foundAt: Date.now(), notes: ""
        });
        ids.add(c.id);
        seenDup.add(k);
        if (stats[c.sourceKey]) stats[c.sourceKey].added++;
      }
      await store.putLeads(fresh);
      await store.pruneLeads(Date.now() - 90 * DAY);
      return fresh.length;
    });
    if (added) store.notifyChange("leads");

    const meta = await getMeta();
    Object.assign(meta, { lastRun: Date.now(), lastRunDate: todayKey(), lastRunStats: stats, lastRunAdded: added, lastTrigger: trigger });
    await saveMeta(meta);
    if (added > 0) {
      chrome.action.setBadgeBackgroundColor({ color: "#0F6E62" });
      chrome.action.setBadgeText({ text: String(added) });
    }
    return { added, stats };
  } finally {
    running = false;
    await chrome.storage.local.set({ runState: { running: false } });
    await schedule();
  }
}

// ---------- Email lookup (Hunter.io) ----------
const isDomain = (s) => /^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(s.trim());

async function hunter(path, params, key) {
  const u = new URL(`https://api.hunter.io/v2/${path}`);
  for (const [k, v] of Object.entries(params)) if (v) u.searchParams.set(k, v);
  u.searchParams.set("api_key", key);
  const r = await fetch(u);
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.errors?.[0]?.details || `Hunter.io returned ${r.status}`);
  return j.data || {};
}

async function findEmail(id) {
  const s = await getSettings();
  if (!s.hunterKey) throw new Error("Add your Hunter.io API key in Settings to look up emails.");
  const lead = await store.getLead(id);
  if (!lead) throw new Error("Lead not found.");
  const company = (lead.companyDomain || lead.company || "").trim();
  if (!company) throw new Error("This lead has no company name. Type it into the company box on the lead card, then try again.");
  const companyParam = isDomain(company) ? { domain: company } : { company };
  const { first, last } = splitName(lead.person || "");
  let patch = null;

  if (first && last) {
    const d = await hunter("email-finder", { ...companyParam, first_name: first, last_name: last }, s.hunterKey);
    if (d.email) patch = { email: d.email, emailConfidence: d.score ?? null, emailSource: "Hunter.io", emailNote: lead.person, phone: lead.phone || d.phone_number || "" };
  }
  if (!patch) {
    const d = await hunter("domain-search", { ...companyParam, limit: "10" }, s.hunterKey);
    const emails = d.emails || [];
    const rank = (e) => /(founder|ceo|cto|owner|vp|head|director|engineering|hiring|talent|recruit|hr|people)/i.test(e.position || "") ? 1 : 0;
    const best = emails.sort((a, b) => rank(b) - rank(a) || (b.confidence || 0) - (a.confidence || 0))[0];
    if (!best) throw new Error(`No public business emails found for ${company}.`);
    patch = {
      email: best.value, emailConfidence: best.confidence ?? null, emailSource: "Hunter.io",
      emailNote: [`${best.first_name || ""} ${best.last_name || ""}`.trim(), best.position].filter(Boolean).join(", "),
      phone: lead.phone || best.phone_number || ""
    };
  }
  patch.emailCheckedAt = Date.now();
  const updated = await store.updateLead(id, (l) => {
    Object.assign(l, patch);
    const c = l.contacts || (l.contacts = { emails: [], phones: [], whatsapp: [], links: [], preferred: "" });
    if (!c.emails.some((e) => e.value === patch.email)) c.emails.push({ value: patch.email, kind: "company", via: "Hunter.io" });
    return l;
  });
  store.notifyChange("leads");
  return Object.assign({}, patch, { id: updated.id });
}

async function logContact() {
  const meta = await getMeta();
  meta.contactLog = meta.contactLog || {};
  const k = todayKey();
  meta.contactLog[k] = (meta.contactLog[k] || 0) + 1;
  for (const d of Object.keys(meta.contactLog)) if (Date.parse(d) < Date.now() - 30 * DAY) delete meta.contactLog[d];
  await saveMeta(meta);
  return { count: meta.contactLog[k] };
}

// ---------- Messages ----------
async function handle(msg, sender) {
  switch (msg?.type) {
    case "li:hello": {
      const tabId = sender && sender.tab ? sender.tab.id : null;
      if (tabId != null && await isSweepTab(tabId)) { onSweepTabReady(tabId); return { sweep: true }; }
      const { li } = await getSettings();
      return { sweep: false, opts: { autoSave: li.autoSaveBrowsing, showSkipped: li.showSkipped } };
    }
    case "li:classify": {
      const r = await withLock(() => processPosts([msg.post || {}], { mode: "browse" }));
      return r.results[0] || {};
    }
    case "li:save": return withLock(() => saveManual(msg.post || {}));
    case "li:saveProfile": return withLock(() => saveProfile(msg.profile || {}));
    case "sweep:start": return startSweep("manual");
    case "sweep:stop": return stopSweep("user");
    case "sweep:state": return { state: await getSweepState(), usage: await todayUsage() };
    case "export:run": return { results: await exportFiles(msg.kinds || ["master", "daily"], REASON_TEXT) };
    case "updateLead": {
      const lead = await store.updateLead(msg.id, msg.patch || {});
      store.notifyChange("leads");
      return lead;
    }
    case "deleteLeads": await store.deleteLeads(msg.ids || []); store.notifyChange("leads"); return { ok: true };
    case "lead:notEmployer": return withLock(() => markNotEmployer(msg.id));
    case "rejected:restore": return withLock(() => restoreRejected(msg.id));
    case "findEmail": return findEmail(msg.id);
    case "logContact": return logContact();
    case "runNow": return runDaily("manual");
    case "settingsChanged": await schedule(); await scheduleSweeps(); return { ok: true };
    case "clearBadge": await chrome.action.setBadgeText({ text: "" }); return { ok: true };
    default: throw new Error("Unknown request");
  }
}

chrome.runtime.onMessage.addListener((msg, sender, send) => {
  if (msg && msg.target === "offscreen") return false;
  handle(msg, sender).then(send, (e) => send({ error: e.message || String(e) }));
  return true;
});
