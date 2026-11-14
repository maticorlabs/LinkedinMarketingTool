// Shared helpers: settings, storage, scoring, contact extraction, templates.

export const DEFAULT_SETTINGS = {
  runTime: "08:00",
  maxAgeDays: 3,
  minScore: 20,
  requireContractSignal: true,
  requireSkillMatch: true,
  skills: ["javascript", "typescript", "react", "angular", "vue", "node", "python", "django",
    "java", "spring", ".net", "c#", "php", "laravel", "flutter", "react native", "android", "ios",
    "aws", "azure", "devops", "full stack", "fullstack", "backend", "frontend", "web app", "mobile app", "api"],
  exclude: ["unpaid", "equity only", "equity-only", "internship", "for exposure"],
  sources: { remoteok: true, remotive: true, reddit: true, hn: true },
  subreddits: ["forhire", "jobbit", "freelance_forhire"],
  hunterKey: "",
  yourName: "",
  yourTitle: "freelance software developer",
  pitch: "",
  linkedinTemplate: "Hi {first}, saw your post about {topic}. I'm a {yourTitle} and have delivered similar projects. {pitch} Happy to share examples if useful. – {yourName}",
  emailSubject: "Re: {topic}",
  emailTemplate: "Hi {first},\n\nI came across your post on {source} about {topic}. I'm {yourName}, a {yourTitle}. {pitch}\n\nWould you be open to a quick call this week to see if I'm a fit?\n\nBest regards,\n{yourName}",
  dailyCap: 20,
  notify: true
};

export const CONTRACT_SIGNALS = ["contract", "contractor", "freelance", "freelancer", "part-time", "part time",
  "hourly", "short-term", "short term", "project-based", "project based", "fixed price", "fixed-price",
  "consulting", "consultant", "1099", "c2c", "corp-to-corp", "gig"];

export const STATUSES = ["new", "contacted", "replied", "won", "dismissed"];

export async function getSettings() {
  const { settings } = await chrome.storage.local.get("settings");
  const s = settings || {};
  return { ...DEFAULT_SETTINGS, ...s, sources: { ...DEFAULT_SETTINGS.sources, ...(s.sources || {}) } };
}
export async function saveSettings(settings) { await chrome.storage.local.set({ settings }); }
export async function getLeads() { const { leads } = await chrome.storage.local.get("leads"); return leads || {}; }
export async function saveLeads(leads) { await chrome.storage.local.set({ leads }); }
export async function getMeta() { const { meta } = await chrome.storage.local.get("meta"); return meta || { contactLog: {} }; }
export async function saveMeta(meta) { await chrome.storage.local.set({ meta }); }

export function todayKey(d = new Date()) {
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
export function stripHtml(html = "") {
  return String(html)
    .replace(/<(br|\/p|p|\/li|li|\/div)[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/&([a-z]+);/gi, (m, n) => ENTITIES[n.toLowerCase()] ?? m)
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n+/g, "\n")
    .trim();
}

function escapeRe(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }
export function kwMatch(text, kw) {
  const k = kw.toLowerCase().trim();
  if (!k) return false;
  if (/^[a-z0-9 -]+$/.test(k)) return new RegExp(`\\b${escapeRe(k)}\\b`, "i").test(text);
  return text.toLowerCase().includes(k);
}

export function scoreLead(text, settings, { inherentContract = false } = {}) {
  const t = String(text || "");
  const excluded = (settings.exclude || []).some((k) => kwMatch(t, k));
  const matched = (settings.skills || []).filter((k) => kwMatch(t, k));
  const signals = CONTRACT_SIGNALS.filter((k) => kwMatch(t, k));
  let score = Math.min(matched.length * 10, 50);
  if (signals.length) score += Math.min(20 + (signals.length - 1) * 5, 30);
  if (inherentContract) score += 20;
  if (/\bremote\b/i.test(t)) score += 5;
  return { score, matched, contract: inherentContract || signals.length > 0, excluded };
}

export function extractContacts(text = "") {
  const t = String(text)
    .replace(/\s*[\[(]\s*at\s*[\])]\s*/gi, "@")
    .replace(/\s*[\[(]\s*dot\s*[\])]\s*/gi, ".");
  const emails = [...new Set((t.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi) || [])
    .map((e) => e.replace(/\.$/, "").toLowerCase()))];
  const phones = [];
  for (const m of t.match(/\+?\(?\d[\d\s().-]{8,18}\d/g) || []) {
    const digits = m.replace(/\D/g, "");
    if (digits.length < 10 || digits.length > 15) continue;
    if (/^(19|20)\d{2}(19|20)\d{2}$/.test(digits)) continue; // year ranges
    phones.push(m.trim());
  }
  return { emails, phones: [...new Set(phones)] };
}

export function splitName(name = "") {
  const parts = String(name).replace(/[^\p{L}\s'-]/gu, " ").trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return { first: "", last: "" };
  return { first: parts[0], last: parts.length > 1 ? parts[parts.length - 1] : "" };
}

export function topicOf(lead) {
  let t = String(lead.title || lead.snippet || "").replace(/\[(hiring|task)\]\s*/gi, "").replace(/\s+/g, " ").trim();
  if (t.length > 70) t = t.slice(0, 70).replace(/\s+\S*$/, "") + "…";
  return t || "your project";
}

export function fillTemplate(tpl, lead, settings) {
  const { first } = splitName(lead.person || "");
  const map = {
    first: first || "there",
    name: lead.person || lead.handle || "there",
    company: lead.company || "your team",
    title: lead.title || "",
    topic: topicOf(lead),
    source: lead.source || "",
    yourName: settings.yourName || "",
    yourTitle: settings.yourTitle || "freelance developer",
    pitch: settings.pitch || ""
  };
  return String(tpl || "")
    .replace(/\{(\w+)\}/g, (m, k) => (k in map ? map[k] : m))
    .replace(/[ \t]{2,}/g, " ")
    .replace(/ +([.,])/g, "$1")
    .trim();
}

export function safeUrl(u) {
  try { const x = new URL(u); return x.protocol === "https:" || x.protocol === "http:" ? x.href : ""; }
  catch { return ""; }
}
