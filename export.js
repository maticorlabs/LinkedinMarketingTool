// Turns saved leads into Excel (XLSX) and CSV files. Pure functions: callers pass the
// leads and sweeps in, so the same code runs in the offscreen page, the dashboard and tests.
import { buildXlsx } from "./xlsx.js";
import { STATUS_LABELS } from "./lib.js";

export const XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
export const FOLDER = "LeadFinder";

const cap = (s) => (s ? String(s).charAt(0).toUpperCase() + String(s).slice(1) : "");
const list = (arr, sep = "; ") => (arr || []).filter(Boolean).join(sep);
const waLink = (e164) => "https://wa.me/" + String(e164 || "").replace(/\D/g, "");
const pad = (n) => String(n).padStart(2, "0");

export function localDay(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
export function fmtDate(ms, dateOnly) {
  if (!ms) return "";
  const d = new Date(ms);
  const day = localDay(ms);
  return dateOnly ? day : `${day} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function leadType(l) {
  if (l.classification === "review") return "Needs review";
  if (l.classification === "manual") return "Saved by you";
  if (l.classification === "employer") return "Employer";
  return l.source === "LinkedIn" ? "LinkedIn" : "Job board";
}

const emailsOf = (l) => (l.contacts && l.contacts.emails && l.contacts.emails.length ? l.contacts.emails.map((e) => e.value) : l.email ? [l.email] : []);
const phonesOf = (l) => (l.contacts && l.contacts.phones && l.contacts.phones.length ? l.contacts.phones : l.phone ? [{ intl: l.phone, e164: "", whatsapp: false }] : []);
const whatsappOf = (l) => (l.contacts && l.contacts.whatsapp) || [];
const req = (l) => l.requirement || {};
const link = (href, label) => (href ? { t: "link", v: label || href, href } : null);

export const LEAD_COLUMNS = [
  { header: "Captured", width: 17, get: (l) => ({ t: "date", v: l.foundAt }) },
  { header: "Posted", width: 17, get: (l) => ({ t: "date", v: l.postedAt }) },
  { header: "Source", width: 11, get: (l) => l.source || "" },
  { header: "Lead type", width: 14, get: leadType },
  { header: "Confidence", width: 11, get: (l) => cap(l.confidence) },
  { header: "Client type", width: 19, get: (l) => l.clientType || "" },
  { header: "Role / requirement", width: 42, get: (l) => req(l).role || l.title || "" },
  { header: "Tech stack", width: 30, get: (l) => list(l.matched, ", ") },
  { header: "Engagement", width: 22, get: (l) => list(req(l).engagement, ", ") },
  { header: "Work mode", width: 13, get: (l) => list(req(l).workMode, ", ") },
  { header: "Location", width: 22, get: (l) => req(l).location || "" },
  { header: "Duration", width: 14, get: (l) => req(l).duration || "" },
  { header: "Rate / budget", width: 20, get: (l) => req(l).rate || "" },
  { header: "Experience", width: 12, get: (l) => req(l).experience || "" },
  { header: "Visa / limits", width: 24, get: (l) => list(req(l).limits, ", ") },
  { header: "End client", width: 20, get: (l) => req(l).endClient || "" },
  { header: "Poster name", width: 22, get: (l) => l.person || l.handle || "" },
  { header: "Poster headline", width: 38, get: (l) => l.headline || "" },
  { header: "Company", width: 24, get: (l) => l.company || "" },
  { header: "Company domain", width: 22, get: (l) => l.companyDomain || "" },
  { header: "Emails", width: 34, get: (l) => list(emailsOf(l)) },
  { header: "Phones", width: 24, get: (l) => list(phonesOf(l).map((p) => p.intl || p.raw)) },
  { header: "WhatsApp", width: 28, get: (l) => { const w = whatsappOf(l); return w.length === 1 ? link(waLink(w[0])) : list(w.map(waLink)); } },
  { header: "Other links", width: 40, get: (l) => list(((l.contacts && l.contacts.links) || []).filter((x) => !/^(?:person|company|whatsapp)$/.test(x.kind)).map((x) => `${x.kind}: ${x.url}`)) },
  { header: "Preferred contact", width: 18, get: (l) => (l.contacts && l.contacts.preferred) || (l.email ? "Email" : "") },
  { header: "LinkedIn profile", width: 32, get: (l) => link(l.profileUrl) },
  { header: "Post link", width: 32, get: (l) => link(l.url) },
  { header: "Post text", width: 60, get: (l) => l.text || l.snippet || "" },
  { header: "Why (filter reasons)", width: 50, get: (l) => list(l.reasons, " | ") },
  { header: "Search", width: 28, get: (l) => l.query || "" },
  { header: "Status", width: 14, get: (l) => STATUS_LABELS[l.status] || cap(l.status) },
  { header: "Notes", width: 30, get: (l) => l.notes || "" },
  { header: "Next follow-up", width: 14, get: (l) => ({ t: "date", v: l.nextFollowUpAt, dateOnly: true }) },
  { header: "Last contacted", width: 17, get: (l) => ({ t: "date", v: l.contactedAt }) },
  { header: "Lead ID", width: 30, get: (l) => l.id }
];

export const CONTACT_COLUMNS = [
  { header: "Type", width: 10 }, { header: "Value", width: 34 }, { header: "WhatsApp link", width: 28 },
  { header: "Name", width: 22 }, { header: "Company", width: 24 }, { header: "Role / requirement", width: 40 },
  { header: "Client type", width: 19 }, { header: "Confidence", width: 11 }, { header: "Status", width: 14 },
  { header: "Post link", width: 32 }, { header: "Captured", width: 17 }, { header: "Lead ID", width: 30 }
];

export const SWEEP_COLUMNS = [
  { header: "Started", width: 17 }, { header: "Finished", width: 17 }, { header: "Trigger", width: 10 },
  { header: "Result", width: 12 }, { header: "Searches run", width: 12 }, { header: "Posts read", width: 11 },
  { header: "New leads", width: 10 }, { header: "Reposts merged", width: 14 }, { header: "Needs review", width: 12 },
  { header: "With email", width: 10 }, { header: "With phone", width: 10 }, { header: "Rejected (by reason)", width: 60 },
  { header: "Note", width: 60 }
];

const NO_CONTACT = new Set(["dismissed", "do-not-contact", "lost"]);

export function leadRows(leads) { return leads.map((l) => LEAD_COLUMNS.map((c) => c.get(l))); }

export function contactRows(leads) {
  const rows = [];
  for (const l of leads) {
    if (NO_CONTACT.has(l.status) || l.classification === "review") continue;
    const base = (type, value, wa) => [type, value, wa ? link(waLink(wa)) : "", l.person || l.handle || "", l.company || "",
      req(l).role || l.title || "", l.clientType || "", cap(l.confidence), STATUS_LABELS[l.status] || cap(l.status),
      link(l.url), { t: "date", v: l.foundAt }, l.id];
    for (const e of emailsOf(l)) rows.push(base("Email", e));
    const wa = new Set(whatsappOf(l));
    for (const p of phonesOf(l)) rows.push(base(p.e164 && wa.has(p.e164) ? "WhatsApp" : "Phone", p.intl || p.raw, p.e164 && wa.has(p.e164) ? p.e164 : ""));
  }
  return rows;
}

export function sweepRows(sweeps, reasonText) {
  return sweeps.map((s) => {
    const st = s.stats || {};
    const rejected = Object.entries(st.rejected || {}).sort((a, b) => b[1] - a[1])
      .map(([k, n]) => `${(reasonText && reasonText[k]) || k}: ${n}`).join("; ");
    return [{ t: "date", v: s.startedAt }, { t: "date", v: s.finishedAt }, s.trigger || "", cap(s.status),
      st.queriesRun || 0, st.postsRead || 0, st.added || 0, st.merged || 0, st.review || 0, st.withEmail || 0, st.withPhone || 0,
      rejected, s.message || ""];
  });
}

// Leads for the "Leads" sheet and the "Needs review" sheet, optionally for one day.
export function selectLeads(all, day) {
  const inDay = (l) => !day || localDay(l.foundAt) === day;
  const active = all.filter((l) => l.status !== "dismissed" && inDay(l));
  return {
    leads: active.filter((l) => l.classification !== "review"),
    review: active.filter((l) => l.classification === "review" && l.status === "new")
  };
}

export async function buildWorkbook({ leads: all, sweeps = [], day = null, reasonText = null }) {
  const { leads, review } = selectLeads(all, day);
  const daySweeps = day ? sweeps.filter((s) => localDay(s.startedAt) === day) : sweeps;
  const bytes = await buildXlsx([
    { name: "Leads", columns: LEAD_COLUMNS, rows: leadRows(leads) },
    { name: "Contacts", columns: CONTACT_COLUMNS, rows: contactRows(leads) },
    { name: "Needs review", columns: LEAD_COLUMNS, rows: leadRows(review) },
    { name: "Sweep log", columns: SWEEP_COLUMNS, rows: sweepRows(daySweeps, reasonText) }
  ]);
  return { bytes, count: leads.length, reviewCount: review.length };
}

// kind: "master" (everything) or "daily" (leads captured on `day`).
export async function buildFile(kind, { leads, sweeps, day, reasonText }) {
  if (kind === "daily") {
    const r = await buildWorkbook({ leads, sweeps, day, reasonText });
    if (!r.count && !r.reviewCount) return null;
    return { ...r, filename: `${FOLDER}/daily/LinkedIn-Leads-${day}.xlsx`, mime: XLSX_MIME };
  }
  const r = await buildWorkbook({ leads, sweeps, reasonText });
  return { ...r, filename: `${FOLDER}/LinkedIn-Leads.xlsx`, mime: XLSX_MIME };
}

// ---------- CSV ----------
function plain(c) {
  if (c == null) return "";
  if (typeof c === "object") {
    if (c.t === "date") return fmtDate(c.v, c.dateOnly);
    if (c.t === "link") return c.href || c.v || "";
    return c.v == null ? "" : c.v;
  }
  return c;
}

// Quotes when needed and stops Excel from running cell text as a formula.
export function csvCell(v) {
  let s = String(v == null ? "" : v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[",\r\n]/.test(s) || s !== s.trim() ? `"${s.replace(/"/g, '""')}"` : s;
}

export function buildCsv(leads) {
  const lines = [LEAD_COLUMNS.map((c) => csvCell(c.header)).join(",")];
  for (const row of leadRows(leads)) lines.push(row.map((c) => csvCell(plain(c))).join(","));
  return "﻿" + lines.join("\r\n") + "\r\n";
}
