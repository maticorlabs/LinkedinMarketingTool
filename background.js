import {
  getSettings, saveSettings, getLeads, saveLeads, getMeta, saveMeta,
  todayKey, stripHtml, scoreLead, extractContacts, splitName
} from "./lib.js";

const ALARM = "dailyRun";
const DAY = 86400000;

// Serialize every change to the lead store so the daily run, the dashboard
// and LinkedIn saves never overwrite each other.
let lock = Promise.resolve();
function withLock(fn) { const p = lock.then(fn, fn); lock = p.catch(() => {}); return p; }

// ---------- Scheduling ----------
async function schedule(settings) {
  const s = settings || await getSettings();
  const [h, m] = String(s.runTime || "08:00").split(":").map(Number);
  const next = new Date();
  next.setHours(h || 0, m || 0, 0, 0);
  if (next.getTime() <= Date.now() + 5000) next.setDate(next.getDate() + 1);
  await chrome.alarms.clear(ALARM);
  await chrome.alarms.create(ALARM, { when: next.getTime() }); // one-shot, re-armed after each run (DST-safe)
}

async function catchUp() {
  const s = await getSettings();
  const meta = await getMeta();
  const [h, m] = s.runTime.split(":").map(Number);
  const due = new Date(); due.setHours(h, m, 0, 0);
  if (meta.lastRunDate !== todayKey() && Date.now() >= due.getTime()) runDaily("catch-up");
}

chrome.runtime.onInstalled.addListener(async (details) => {
  const s = await getSettings();
  await saveSettings(s);
  await schedule(s);
  if (details.reason === "install") chrome.tabs.create({ url: chrome.runtime.getURL("dashboard.html#settings") });
});
chrome.runtime.onStartup.addListener(async () => { await schedule(); catchUp(); });
chrome.alarms.onAlarm.addListener((a) => { if (a.name === ALARM) runDaily("schedule"); });

// ---------- Sources ----------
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
  const hits = search.hits || [];
  const threads = [
    { hit: hits.find((h) => /who is hiring/i.test(h.title)), freelance: false },
    { hit: hits.find((h) => /seeking freelancer/i.test(h.title)), freelance: true }
  ].filter((t) => t.hit);
  const out = [];
  for (const { hit, freelance } of threads) {
    const item = await getJson(`https://hn.algolia.com/api/v1/items/${hit.objectID}`);
    for (const c of item.children || []) {
      if (!c.text || !c.author) continue;
      const firstHtml = c.text.split(/<p>/i)[0];
      const firstLine = stripHtml(firstHtml).slice(0, 160);
      if (freelance && !/^\s*seeking freelancer/i.test(firstLine)) continue;
      const body = stripHtml(c.text);
      out.push({
        id: `hn:${c.id}`, sourceKey: "Hacker News", source: freelance ? "HN Seeking Freelancer" : "HN Who's Hiring",
        title: firstLine, company: freelance ? "" : firstLine.split("|")[0].trim().slice(0, 80),
        handle: c.author, profileUrl: `https://news.ycombinator.com/user?id=${c.author}`,
        url: `https://news.ycombinator.com/item?id=${c.id}`,
        snippet: body.slice(0, 500), postedAt: (c.created_at_i || 0) * 1000,
        text: body, inherentContract: freelance
      });
    }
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

function prune(leads) {
  const cutoff = Date.now() - 90 * DAY;
  for (const [id, l] of Object.entries(leads)) {
    if ((l.status === "new" || l.status === "dismissed") && l.foundAt < cutoff) delete leads[id];
  }
}

// ---------- Daily run ----------
let running = false;
async function runDaily(trigger) {
  if (running) return { skipped: true };
  running = true;
  await chrome.storage.local.set({ runState: { running: true, startedAt: Date.now() } });
  try {
    const s = await getSettings();
    const active = Object.entries(FETCHERS).filter(([k]) => s.sources[k]).map(([, v]) => v);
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
      const leads = await getLeads();
      const seenDup = new Set(Object.values(leads).map(dupKey));
      let count = 0;
      for (const c of candidates) {
        if (leads[c.id] || (c.postedAt && c.postedAt < cutoff)) continue;
        const k = dupKey(c);
        if (c.company && seenDup.has(k)) continue;
        const sc = scoreLead(c.text, s, { inherentContract: c.inherentContract });
        if (sc.excluded) continue;
        if (s.requireContractSignal && !sc.contract) continue;
        if (s.requireSkillMatch && !sc.matched.length) continue;
        if (sc.score < s.minScore) continue;
        const contacts = extractContacts(c.text);
        const { text, inherentContract, ...rest } = c;
        leads[c.id] = {
          ...rest, score: sc.score, matched: sc.matched,
          email: contacts.emails[0] || "", emailSource: contacts.emails[0] ? "post" : "",
          phone: contacts.phones[0] || "", status: "new", foundAt: Date.now(), notes: ""
        };
        seenDup.add(k);
        if (stats[c.sourceKey]) stats[c.sourceKey].added++;
        count++;
      }
      prune(leads);
      await saveLeads(leads);
      return count;
    });

    const meta = await getMeta();
    Object.assign(meta, { lastRun: Date.now(), lastRunDate: todayKey(), lastRunStats: stats, lastRunAdded: added, lastTrigger: trigger });
    await saveMeta(meta);

    if (added > 0) {
      chrome.action.setBadgeBackgroundColor({ color: "#0F6E62" });
      chrome.action.setBadgeText({ text: String(added) });
      if (s.notify) {
        chrome.notifications.create(`run-${Date.now()}`, {
          type: "basic", iconUrl: "icons/icon128.png",
          title: `${added} new freelance lead${added === 1 ? "" : "s"}`,
          message: "Open the dashboard to review today's leads."
        });
      }
    }
    return { added, stats };
  } finally {
    running = false;
    await chrome.storage.local.set({ runState: { running: false } });
    await schedule();
  }
}

chrome.notifications.onClicked.addListener(() => chrome.tabs.create({ url: chrome.runtime.getURL("dashboard.html") }));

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
  const lead = (await getLeads())[id];
  if (!lead) throw new Error("Lead not found.");
  const company = (lead.company || "").trim();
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
  await updateLead(id, patch);
  return patch;
}

// ---------- Lead mutations ----------
function updateLead(id, patch) {
  return withLock(async () => {
    const leads = await getLeads();
    if (!leads[id]) throw new Error("Lead not found.");
    leads[id] = { ...leads[id], ...patch };
    await saveLeads(leads);
    return leads[id];
  });
}

function saveLinkedInLead(l) {
  return withLock(async () => {
    const s = await getSettings();
    const leads = await getLeads();
    const id = `linkedin:${l.urn || l.profileUrl || l.postUrl}`;
    if (leads[id]) return { added: false, id };
    const companyMatch = (l.headline || "").match(/\b(?:at|@)\s+([^|·•,]+)/i);
    const text = `${l.headline || ""} ${l.snippet || ""}`;
    const sc = scoreLead(text, s);
    const contacts = extractContacts(l.snippet || "");
    leads[id] = {
      id, source: "LinkedIn", sourceKey: "LinkedIn",
      title: (l.snippet || l.headline || "LinkedIn profile").split("\n")[0].slice(0, 120),
      person: l.person || "", headline: l.headline || "",
      company: companyMatch ? companyMatch[1].trim() : "",
      url: l.postUrl || l.profileUrl, profileUrl: l.profileUrl || "",
      snippet: (l.snippet || "").slice(0, 600), postedAt: Date.now(),
      score: sc.score, matched: sc.matched,
      email: contacts.emails[0] || "", emailSource: contacts.emails[0] ? "post" : "",
      phone: contacts.phones[0] || "", status: "new", foundAt: Date.now(), notes: ""
    };
    await saveLeads(leads);
    return { added: true, id };
  });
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

async function handle(msg) {
  switch (msg?.type) {
    case "runNow": return runDaily("manual");
    case "saveLinkedInLead": return saveLinkedInLead(msg.lead || {});
    case "updateLead": return updateLead(msg.id, msg.patch || {});
    case "deleteLeads": return withLock(async () => {
      const leads = await getLeads(); for (const id of msg.ids || []) delete leads[id];
      await saveLeads(leads); return { ok: true };
    });
    case "findEmail": return findEmail(msg.id);
    case "logContact": return logContact();
    case "settingsChanged": await schedule(); return { ok: true };
    case "clearBadge": await chrome.action.setBadgeText({ text: "" }); return { ok: true };
    default: throw new Error("Unknown request");
  }
}

chrome.runtime.onMessage.addListener((msg, _sender, send) => {
  handle(msg).then(send, (e) => send({ error: e.message || String(e) }));
  return true;
});
