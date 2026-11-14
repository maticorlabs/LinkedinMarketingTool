// Background helpers that turn LinkedIn posts into saved leads: classify, de-duplicate,
// merge reposts, and record your corrections. Uses li-rules.js (globalThis.FLFRules).
import { getSettings } from "./lib.js";
import * as store from "./store.js";

const R = () => globalThis.FLFRules;

export function postKey(post) {
  if (post.urn) return `linkedin:${post.urn}`;
  const text = R().normalizeText(post.text || "").slice(0, 400);
  return `linkedin:text:${R().hash32(text, 0x811c9dc5)}${R().hash32(text, 7)}`;
}

function leadFromPost(post, c, ctx = {}) {
  const now = Date.now();
  const firstEmail = c.contacts.emails[0];
  const firstPhone = c.contacts.phones[0];
  const author = post.author || {};
  const queryLabel = ctx.query ? ctx.query.label : ctx.mode === "browse" ? "Saved while browsing" : "";
  return {
    id: postKey(post),
    source: "LinkedIn",
    sourceKey: "LinkedIn",
    channel: "post",
    urn: post.urn || "",
    url: post.postUrl || post.pageUrl || "",
    postedAt: R().postTimeFromUrn(post.urn) || R().relTimeToMs(post.relTime, now) || null,
    foundAt: now,
    query: queryLabel,
    title: (c.requirement && c.requirement.role) || "LinkedIn post",
    person: author.name || "",
    headline: author.headline || "",
    profileUrl: author.profileUrl || "",
    posterType: author.type || "person",
    reposter: post.reposter || null,
    company: c.company || "",
    companyDomain: c.companyDomain || "",
    snippet: c.text.slice(0, 600),
    text: c.text.slice(0, 8000),
    classification: c.label,
    confidence: c.confidence,
    clientType: c.clientType,
    reasons: c.reasons || [],
    matched: c.tech || [],
    score: c.score || 0,
    requirement: c.requirement,
    contacts: c.contacts,
    email: firstEmail ? firstEmail.value : "",
    emailSource: firstEmail ? "post" : "",
    phone: firstPhone ? firstPhone.intl : "",
    hasImage: !!post.hasImage,
    jobUrl: (post.jobCard && post.jobCard.url) || "",
    fingerprint: R().fingerprint(c.text),
    alsoPostedBy: [],
    status: "new",
    notes: "",
    nextFollowUpAt: null,
    contactedVia: "",
    history: [{ at: now, action: "captured", note: queryLabel }]
  };
}

// The same requirement reposted by someone else: keep one lead, add the new poster and contacts.
function mergeInto(existing, lead) {
  existing.alsoPostedBy = (existing.alsoPostedBy || [])
    .concat({ name: lead.person, profileUrl: lead.profileUrl, url: lead.url, at: lead.foundAt })
    .slice(-20);
  const c = existing.contacts || { emails: [], phones: [], whatsapp: [], links: [], preferred: "" };
  for (const e of lead.contacts.emails) if (!c.emails.some((x) => x.value === e.value)) c.emails.push(e);
  for (const p of lead.contacts.phones) if (!c.phones.some((x) => x.e164 === p.e164)) c.phones.push(p);
  for (const w of lead.contacts.whatsapp) if (!c.whatsapp.includes(w)) c.whatsapp.push(w);
  for (const l of lead.contacts.links) if (!c.links.some((x) => x.url === l.url)) c.links.push(l);
  existing.contacts = c;
  if (!existing.email && c.emails[0]) { existing.email = c.emails[0].value; existing.emailSource = "post"; }
  if (!existing.phone && c.phones[0]) existing.phone = c.phones[0].intl;
  (existing.history = existing.history || []).push({ at: lead.foundAt, action: "reposted", note: lead.person });
  return existing;
}

async function saveLead(lead) {
  const dup = lead.fingerprint ? await store.findByFingerprint(lead.fingerprint) : null;
  if (dup && dup.id !== lead.id) {
    await store.putLead(mergeInto(dup, lead));
    return { id: dup.id, merged: true };
  }
  await store.putLead(lead);
  return { id: lead.id, merged: false };
}

function rejectedRow(id, post, c, ctx) {
  return {
    id, at: Date.now(), reason: c.reason, reasonText: c.reasonText, reasons: c.reasons || [],
    snippet: c.text.slice(0, 400), text: c.text.slice(0, 4000), author: post.author || {},
    postUrl: post.postUrl || "", urn: post.urn || "", links: post.links || [], mentions: post.mentions || [],
    relTime: post.relTime || "", query: ctx.query ? ctx.query.label : ctx.mode || ""
  };
}

const BROWSE_NOISE = new Set(["not_software", "too_short", "promoted", "no_hiring_intent"]);

const resultOf = (lead) => ({ id: lead.id, label: lead.classification, confidence: lead.confidence, clientType: lead.clientType, saved: true, existing: true });

// mode "sweep": save employers (and "needs review" if enabled); skip posts already seen.
// mode "browse": classify every post; auto-save only high-confidence employers.
export async function processPosts(posts, ctx = {}) {
  const li = (await getSettings()).li;
  const mode = ctx.mode || "sweep";
  const out = { read: 0, fresh: 0, added: 0, merged: 0, review: 0, withEmail: 0, withPhone: 0, rejected: {}, results: [] };
  const keys = posts.map(postKey);
  const unseen = mode === "sweep" ? new Set(await store.filterUnseen(keys)) : new Set(keys);
  const rejectedRows = [], seenNow = [];
  for (let i = 0; i < posts.length; i++) {
    const post = posts[i], id = keys[i];
    out.read++;
    const existing = await store.getLead(id);
    if (existing) { out.results.push(resultOf(existing)); continue; }
    if (!unseen.has(id)) { out.results.push({ id, label: "seen" }); continue; }
    out.fresh++;
    seenNow.push(id);
    const c = R().classifyPost(post, li);
    if (c.label === "rejected") {
      out.rejected[c.reason] = (out.rejected[c.reason] || 0) + 1;
      // While browsing, most feed posts are simply unrelated; only keep the ones worth checking.
      if (mode === "sweep" || !BROWSE_NOISE.has(c.reason)) rejectedRows.push(rejectedRow(id, post, c, Object.assign({ mode }, ctx)));
      out.results.push({ id, label: "rejected", reason: c.reason, reasonText: c.reasonText });
      continue;
    }
    const save = mode === "sweep"
      ? c.label === "employer" || li.saveReview
      : li.autoSaveBrowsing && c.label === "employer" && c.confidence === "high";
    if (!save) { out.results.push({ id, label: c.label, confidence: c.confidence, clientType: c.clientType, saved: false }); continue; }
    const lead = leadFromPost(post, c, Object.assign({ mode }, ctx));
    const r = await saveLead(lead);
    if (r.merged) out.merged++;
    else {
      out.added++;
      if (lead.classification === "review") out.review++;
      if (lead.contacts.emails.length) out.withEmail++;
      if (lead.contacts.phones.length) out.withPhone++;
    }
    out.results.push({ id: r.id, label: c.label, confidence: c.confidence, clientType: c.clientType, saved: true, merged: r.merged });
  }
  if (rejectedRows.length) await store.addRejected(rejectedRows);
  if (mode === "sweep" && seenNow.length) await store.markSeen(seenNow);
  if (out.added || out.merged) store.notifyChange("leads");
  else if (rejectedRows.length) store.notifyChange("rejected");
  return out;
}

// You pressed "Save lead" (or "Save anyway"): save it even if the filter disagreed.
export async function saveManual(post, ctx = {}) {
  const li = (await getSettings()).li;
  const id = postKey(post);
  if (await store.getLead(id)) return { added: false, id };
  let c = R().classifyPost(post, li);
  if (c.label === "rejected") {
    const text = c.text, lower = text.toLowerCase();
    const requirement = R().extractRequirement(text, lower, "");
    requirement.engagement = R().engagementOf(lower).tags;
    requirement.workMode = R().workModeOf(lower);
    const contacts = R().extractContacts(text, post.links || [], lower);
    await store.addFeedback({ id: `fb-${Date.now()}`, at: Date.now(), kind: "saved-although-rejected", leadId: id, was: c.reason, text: text.slice(0, 4000), author: post.author || {} });
    c = {
      label: "manual", confidence: "medium", clientType: R().clientTypeOf(post, lower),
      reasons: (c.reasons || []).concat("Saved by you although the filter said: " + c.reasonText),
      tech: R().techTags(lower), requirement, contacts, company: R().companyOf(post, text),
      companyDomain: contacts.companyDomain, score: 50, text
    };
  } else if (c.label === "review") {
    c.label = "manual";
  }
  const r = await saveLead(leadFromPost(post, c, Object.assign({ mode: "browse" }, ctx)));
  store.notifyChange("leads");
  return { added: !r.merged, merged: r.merged, id: r.id };
}

// "Actually a lead" from the rejected list.
export async function restoreRejected(id) {
  const row = await store.getRejected(id);
  if (!row) throw new Error("That post is no longer in the rejected list.");
  const post = { urn: row.urn, postUrl: row.postUrl, text: row.text, author: row.author, links: row.links, mentions: row.mentions, relTime: row.relTime };
  const res = await saveManual(post, { query: { label: row.query || "Rejected list" } });
  await store.deleteRejected(id);
  store.notifyChange("rejected");
  return res;
}

// "Not an employer": remove the lead, keep it as a rejected example and a tuning sample.
export async function markNotEmployer(id) {
  const lead = await store.getLead(id);
  if (!lead) throw new Error("Lead not found.");
  await store.addFeedback({ id: `fb-${Date.now()}`, at: Date.now(), kind: "not-an-employer", leadId: id, was: lead.classification, text: (lead.text || lead.snippet || "").slice(0, 4000), author: { name: lead.person, headline: lead.headline, profileUrl: lead.profileUrl, type: lead.posterType } });
  await store.addRejected([{ id, at: Date.now(), reason: "user", reasonText: "You marked it as not an employer", reasons: lead.reasons || [], snippet: (lead.text || lead.snippet || "").slice(0, 400), text: (lead.text || lead.snippet || "").slice(0, 4000), author: { name: lead.person, headline: lead.headline, profileUrl: lead.profileUrl, type: lead.posterType }, postUrl: lead.url, urn: lead.urn || "", links: [], query: lead.query || "" }]);
  await store.deleteLeads([id]);
  store.notifyChange("leads");
  return { ok: true };
}

export async function saveProfile(profile) {
  const id = `linkedin:profile:${profile.profileUrl}`;
  if (await store.getLead(id)) return { added: false, id };
  const text = [profile.headline, profile.about].filter(Boolean).join("\n\n");
  const lower = text.toLowerCase();
  const contacts = R().extractContacts(text, [], lower);
  const m = (profile.headline || "").match(/\b(?:at|@)\s+([^|·•,(]{2,60})/i);
  const now = Date.now();
  await store.putLead({
    id, source: "LinkedIn", sourceKey: "LinkedIn", channel: "profile", url: profile.profileUrl, profileUrl: profile.profileUrl,
    postedAt: null, foundAt: now, query: "Saved profile", title: profile.headline || "LinkedIn profile",
    person: profile.person || "", headline: profile.headline || "", posterType: "person", company: m ? m[1].trim() : "",
    companyDomain: contacts.companyDomain, snippet: text.slice(0, 600), text: text.slice(0, 8000),
    classification: "manual", confidence: "medium", clientType: "Unknown", reasons: ["Profile saved by you"],
    matched: R().techTags(lower), score: 50, requirement: { role: profile.headline || "", engagement: [], workMode: [], limits: [] },
    contacts, email: contacts.emails[0] ? contacts.emails[0].value : "", emailSource: contacts.emails[0] ? "profile" : "",
    phone: contacts.phones[0] ? contacts.phones[0].intl : "", fingerprint: "", alsoPostedBy: [],
    status: "new", notes: "", nextFollowUpAt: null, contactedVia: "", history: [{ at: now, action: "captured", note: "profile" }]
  });
  store.notifyChange("leads");
  return { added: true, id };
}
