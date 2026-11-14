// LinkedIn sweep engine (background). Opens LinkedIn post searches in a window of its own,
// asks the content script to read posts and load more, one query at a time, within the
// daily caps. Stops at once on a login wall, security check or usage-limit message.
import { getSettings, getMeta, saveMeta, todayKey } from "./lib.js";
import * as store from "./store.js";
import { processPosts } from "./leads.js";

const R = () => globalThis.FLFRules;
const STATE_KEY = "sweep";
export const ALARM_NEXT = "sweepNext";
export const ALARM_SCHEDULE = "sweepSchedule";
const SCROLL_DELAY = [4000, 9000];
const QUERY_DELAY = [45000, 90000];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rand = ([a, b]) => Math.round(a + Math.random() * (b - a));
let stepping = false;
let hooks = { onFinished: async () => {} };

export function configureSweep(h) { hooks = Object.assign(hooks, h); }
export async function getSweepState() { return (await chrome.storage.session.get(STATE_KEY))[STATE_KEY] || null; }
async function setState(s) { await chrome.storage.session.set({ [STATE_KEY]: s }); }
const isActive = (s) => !!s && (s.status === "running" || s.status === "waiting");

const emptyStats = () => ({ queriesRun: 0, postsRead: 0, fresh: 0, added: 0, merged: 0, review: 0, withEmail: 0, withPhone: 0, rejected: {}, noResults: 0, layoutMisses: 0, errors: 0 });

function summary(s) {
  return { id: s.id, startedAt: s.startedAt, finishedAt: s.finishedAt || null, trigger: s.trigger, status: s.status, stats: s.stats, perQuery: s.perQuery, message: s.message || "", stopReason: s.stopReason || "" };
}

async function bumpDaily(fields) {
  const meta = await getMeta();
  const k = todayKey();
  const daily = meta.liDaily || {};
  const day = daily[k] || { sweeps: 0, queries: 0, posts: 0 };
  for (const [f, n] of Object.entries(fields)) day[f] = (day[f] || 0) + n;
  daily[k] = day;
  for (const d of Object.keys(daily)) if (Date.parse(d) < Date.now() - 14 * 86400000) delete daily[d];
  meta.liDaily = daily;
  await saveMeta(meta);
  return day;
}

export async function todayUsage() {
  const meta = await getMeta();
  return (meta.liDaily || {})[todayKey()] || { sweeps: 0, queries: 0, posts: 0 };
}

export async function startSweep(trigger = "manual") {
  const current = await getSweepState();
  if (isActive(current)) return { error: "A LinkedIn sweep is already running." };
  const { li } = await getSettings();
  const day = await todayUsage();
  if (day.sweeps >= li.maxSweepsPerDay) return { error: `Daily limit reached: ${day.sweeps} of ${li.maxSweepsPerDay} sweeps today. You can change the limit in the LinkedIn tab.` };
  const left = li.maxQueriesPerDay - day.queries;
  if (left <= 0) return { error: `Daily limit reached: ${day.queries} of ${li.maxQueriesPerDay} searches today.` };
  const all = R().buildQueries(li);
  if (!all.length) return { error: "All searches are switched off. Turn some on in the LinkedIn tab." };

  const meta = await getMeta();
  const n = Math.min(li.queriesPerSweep, left, all.length);
  const cursor = (meta.liCursor || 0) % all.length;
  const queries = Array.from({ length: n }, (_, i) => all[(cursor + i) % all.length]).map((q) => ({ id: q.id, label: q.label, url: q.url }));
  meta.liCursor = (cursor + n) % all.length;
  await saveMeta(meta);
  await bumpDaily({ sweeps: 1 });

  const win = await chrome.windows.create({ url: queries[0].url, focused: false, type: "normal", width: 1180, height: 900 });
  const state = {
    id: `sw-${Date.now()}`, status: "running", trigger, startedAt: Date.now(), finishedAt: null,
    windowId: win.id, tabId: win.tabs && win.tabs[0] ? win.tabs[0].id : null,
    queries, index: 0, ranIndex: -1, stats: emptyStats(), perQuery: [], current: null, message: "", stopReason: ""
  };
  await setState(state);
  await store.putSweep(summary(state));
  store.notifyChange("sweep");
  return { ok: true, state };
}

// Called when the sweep tab finishes loading (and from the content script's hello).
export async function onSweepTabReady(tabId) {
  const s = await getSweepState();
  if (!s || s.status !== "running" || s.tabId !== tabId || s.ranIndex === s.index) return;
  setTimeout(() => { runQuery().catch((e) => console.warn("sweep step failed", e)); }, 2500);
}

export async function isSweepTab(tabId) {
  const s = await getSweepState();
  return isActive(s) && s.tabId === tabId;
}

async function send(tabId, msg) {
  try { return await chrome.tabs.sendMessage(tabId, msg); }
  catch (e) { return { error: String((e && e.message) || e) }; }
}

async function runQuery() {
  if (stepping) return;
  let s = await getSweepState();
  if (!s || s.status !== "running" || s.ranIndex === s.index) return;
  stepping = true;
  const { li } = await getSettings();
  const q = s.queries[s.index];
  const qStats = { id: q.id, label: q.label, posts: 0, added: 0, outcome: "done" };
  s.ranIndex = s.index;
  s.current = { label: q.label, startedAt: Date.now(), posts: 0, added: 0 };
  await setState(s);
  store.notifyChange("sweep");
  let idle = 0;
  try {
    for (let i = 0; i <= li.maxScrollsPerQuery; i++) {
      s = await getSweepState();
      if (!s || s.status !== "running") { qStats.outcome = "stopped"; break; }
      let res = await send(s.tabId, { type: "sweep:step", wait: i === 0 ? 20000 : 4000 });
      if (res && res.error && i === 0) { await sleep(4000); res = await send(s.tabId, { type: "sweep:step", wait: 15000 }); }
      if (!res || res.error) { qStats.outcome = "error"; break; }
      if (res.block) { qStats.outcome = `blocked:${res.block}`; break; }
      const posts = res.posts || [];
      if (posts.length) {
        const r = await processPosts(posts, { mode: "sweep", query: q });
        s = await getSweepState();
        if (!s) break;
        const st = s.stats;
        st.postsRead += r.read; st.fresh += r.fresh; st.added += r.added; st.merged += r.merged; st.review += r.review;
        st.withEmail += r.withEmail; st.withPhone += r.withPhone;
        for (const [k, n] of Object.entries(r.rejected)) st.rejected[k] = (st.rejected[k] || 0) + n;
        qStats.posts += r.read; qStats.added += r.added;
        s.current = Object.assign(s.current || {}, { posts: qStats.posts, added: qStats.added });
        await setState(s);
        store.notifyChange("sweep");
        idle = r.fresh ? 0 : idle + 1;
      } else idle++;
      if (res.noResults) { qStats.outcome = "no results"; break; }
      if (res.layoutProblem) { qStats.outcome = "layout"; break; }
      if (qStats.posts >= li.maxPostsPerQuery || idle >= 2) break;
      await sleep(rand(SCROLL_DELAY));
    }
  } finally {
    stepping = false;
  }
  await finishQuery(qStats);
}

const BLOCK_MESSAGES = {
  login: "LinkedIn is asking you to sign in. Sign in, then start the sweep again.",
  checkpoint: "LinkedIn is showing a security check. Complete it yourself in the sweep window. The sweep has stopped.",
  captcha: "LinkedIn is showing a security check. Complete it yourself in the sweep window. The sweep has stopped.",
  limit: "LinkedIn says a search or usage limit was reached. The sweep stopped; try again tomorrow.",
  restricted: "LinkedIn shows an account restriction notice. The sweep stopped. Don't run sweeps until it's resolved."
};

async function finishQuery(qStats) {
  let s = await getSweepState();
  if (!s) return;
  s.perQuery.push(qStats);
  s.stats.queriesRun++;
  s.current = null;
  await setState(s);
  await bumpDaily({ queries: 1, posts: qStats.posts });
  if (qStats.outcome.startsWith("blocked:")) {
    const kind = qStats.outcome.slice(8);
    return stopSweep("blocked", BLOCK_MESSAGES[kind] || "LinkedIn blocked the page. The sweep stopped.");
  }
  if (qStats.outcome === "stopped") return;
  if (qStats.outcome === "no results") s.stats.noResults++;
  if (qStats.outcome === "layout") {
    s.stats.layoutMisses++;
    if (s.stats.layoutMisses >= 2) {
      await setState(s);
      return stopSweep("layout", "No posts could be read on two searches in a row. LinkedIn's page layout has probably changed; the selectors in li-dom.js need updating.");
    }
  }
  if (qStats.outcome === "error") {
    s.stats.errors++;
    if (s.stats.errors >= 3) { await setState(s); return stopSweep("error", "The LinkedIn tab stopped responding."); }
  }
  s.index++;
  if (s.index >= s.queries.length) { await setState(s); return finishSweep(); }
  s.status = "waiting";
  s.nextAt = Date.now() + rand(QUERY_DELAY);
  await setState(s);
  await store.putSweep(summary(s));
  store.notifyChange("sweep");
  await chrome.alarms.create(ALARM_NEXT, { when: s.nextAt });
}

export async function onNextAlarm() {
  const s = await getSweepState();
  if (!s || s.status !== "waiting") return;
  try { await chrome.tabs.get(s.tabId); }
  catch { return stopSweep("closed", "The sweep window was closed."); }
  s.status = "running";
  await setState(s);
  store.notifyChange("sweep");
  await chrome.tabs.update(s.tabId, { url: s.queries[s.index].url });
}

async function closeWindow(s) {
  try { await chrome.windows.remove(s.windowId); } catch { /* already closed */ }
}

async function finishSweep() {
  const s = await getSweepState();
  if (!s) return;
  s.status = "finished";
  s.finishedAt = Date.now();
  s.message = `${s.stats.added} new lead${s.stats.added === 1 ? "" : "s"} (${s.stats.withEmail} with email, ${s.stats.withPhone} with phone) from ${s.stats.postsRead} posts in ${s.stats.queriesRun} searches.`;
  await setState(s);
  await store.putSweep(summary(s));
  await chrome.alarms.clear(ALARM_NEXT);
  const { li } = await getSettings();
  if (li.closeWindowWhenDone) await closeWindow(s);
  store.notifyChange("sweep");
  await hooks.onFinished(s, { blocked: false });
}

export async function stopSweep(reason = "user", message = "") {
  const s = await getSweepState();
  if (!isActive(s)) return { ok: true, already: true };
  s.status = reason === "blocked" ? "blocked" : "stopped";
  s.stopReason = reason;
  s.finishedAt = Date.now();
  s.message = message || (reason === "user" ? "Stopped by you." : reason === "closed" ? "The sweep window was closed." : "Stopped.");
  await setState(s);
  await store.putSweep(summary(s));
  await chrome.alarms.clear(ALARM_NEXT);
  const { li } = await getSettings();
  // Leave the window open when LinkedIn needs you (sign-in or security check).
  if (reason !== "blocked" && reason !== "closed" && li.closeWindowWhenDone) await closeWindow(s);
  store.notifyChange("sweep");
  await hooks.onFinished(s, { blocked: reason === "blocked" });
  return { ok: true };
}

export async function onWindowRemoved(windowId) {
  const s = await getSweepState();
  if (isActive(s) && s.windowId === windowId) await stopSweep("closed", "The sweep window was closed.");
}

// After a browser restart or a worker crash mid-search, carry on with the next search.
export async function resumeIfNeeded() {
  const s = await getSweepState();
  if (!s || s.status !== "running" || stepping) return;
  if (s.ranIndex === s.index && s.current) {
    s.perQuery.push({ id: s.queries[s.index].id, label: s.queries[s.index].label, posts: s.current.posts || 0, added: s.current.added || 0, outcome: "interrupted" });
    s.index++;
    s.current = null;
    if (s.index >= s.queries.length) { await setState(s); return finishSweep(); }
  }
  s.status = "waiting";
  s.nextAt = Date.now() + 30000;
  await setState(s);
  await chrome.alarms.create(ALARM_NEXT, { when: s.nextAt });
}

// ---------- Schedule ----------
export async function scheduleSweeps() {
  await chrome.alarms.clear(ALARM_SCHEDULE);
  const { li } = await getSettings();
  if (!li.schedule || !li.schedule.enabled) return;
  const now = Date.now();
  let next = null;
  for (const t of li.schedule.times || []) {
    const [h, m] = String(t).split(":").map(Number);
    if (!Number.isFinite(h)) continue;
    const d = new Date();
    d.setHours(h, m || 0, 0, 0);
    if (d.getTime() <= now + 5000) d.setDate(d.getDate() + 1);
    if (!next || d.getTime() < next) next = d.getTime();
  }
  if (next) await chrome.alarms.create(ALARM_SCHEDULE, { when: next });
}

export async function onScheduleAlarm() {
  const r = await startSweep("schedule");
  if (r.error) {
    const meta = await getMeta();
    meta.lastSweepError = { at: Date.now(), message: r.error };
    await saveMeta(meta);
  }
  await scheduleSweeps();
}
