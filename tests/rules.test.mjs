// Run with: node --test tests/
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import posts from "./fixtures/posts.mjs";

const require = createRequire(import.meta.url);
const R = require("../li-rules.js");

const classify = (p) => R.classifyPost({ text: p.text, author: p.author, links: p.links || [], promoted: !!p.promoted }, p.opts);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

test("fixture posts are classified as expected", () => {
  const failures = [];
  const tally = { employer: 0, review: 0, rejected: 0 };
  for (const p of posts) {
    const r = classify(p);
    tally[r.label]++;
    const e = p.expect;
    const errs = [];
    if (r.label !== e.label) errs.push(`label=${r.label} (want ${e.label})`);
    if (e.reason && ![].concat(e.reason).includes(r.reason)) errs.push(`reason=${r.reason} (want ${[].concat(e.reason).join("|")})`);
    if (r.label !== "rejected") {
      if (e.confidence && r.confidence !== e.confidence) errs.push(`confidence=${r.confidence} (want ${e.confidence})`);
      if (e.clientType && r.clientType !== e.clientType) errs.push(`clientType=${r.clientType} (want ${e.clientType})`);
      if (e.emails && !same(r.contacts.emails.map((x) => x.value), e.emails)) errs.push(`emails=${JSON.stringify(r.contacts.emails.map((x) => x.value))}`);
      if (e.phones && !same(r.contacts.phones.map((x) => x.e164), e.phones)) errs.push(`phones=${JSON.stringify(r.contacts.phones.map((x) => x.e164))}`);
      if (e.whatsapp && !same(r.contacts.whatsapp, e.whatsapp)) errs.push(`whatsapp=${JSON.stringify(r.contacts.whatsapp)}`);
      if (e.workMode && !same(r.requirement.workMode, e.workMode)) errs.push(`workMode=${JSON.stringify(r.requirement.workMode)}`);
      if (e.limits && !same(r.requirement.limits, e.limits)) errs.push(`limits=${JSON.stringify(r.requirement.limits)}`);
      if (e.duration && r.requirement.duration !== e.duration) errs.push(`duration=${r.requirement.duration}`);
      if (e.role && r.requirement.role !== e.role) errs.push(`role=${r.requirement.role}`);
      if (e.endClient && r.requirement.endClient !== e.endClient) errs.push(`endClient=${r.requirement.endClient}`);
      if (e.linkKinds && !same(r.contacts.links.map((x) => x.kind), e.linkKinds)) errs.push(`links=${JSON.stringify(r.contacts.links.map((x) => x.kind))}`);
    }
    if (errs.length) failures.push(`${p.id}: ${errs.join("; ")}\n      why: ${(r.reasons || []).join(" | ")}`);
  }
  const summary = `${posts.length} posts: ${tally.employer} employer, ${tally.review} review, ${tally.rejected} rejected`;
  assert.equal(failures.length, 0, `${summary}\n${failures.join("\n")}`);
});

test("query URLs use LinkedIn post search with date and sort filters", () => {
  const qs = R.buildQueries({ customQueries: ['"need a flutter developer"'], disabledQueries: ["s-qa"] });
  assert.ok(qs.length >= 20);
  assert.ok(!qs.some((q) => q.id === "s-qa"));
  const custom = qs.find((q) => q.group === "Custom");
  assert.ok(custom);
  const u = new URL(custom.url);
  assert.equal(u.origin + u.pathname, "https://www.linkedin.com/search/results/content/");
  assert.equal(u.searchParams.get("keywords"), '"need a flutter developer"');
  assert.equal(u.searchParams.get("datePosted"), '"past-24h"');
  assert.equal(u.searchParams.get("sortBy"), '"date_posted"');
  for (const q of qs) assert.ok(q.q.length < 260, `${q.id} query too long`);
});

test("post time is decoded from the LinkedIn post ID", () => {
  const ms = Date.UTC(2026, 10, 13, 12, 0, 0);
  const id = (BigInt(ms) << 22n) + 123456n;
  assert.equal(R.postTimeFromUrn(`urn:li:activity:${id}`), ms);
  assert.equal(R.postTimeFromUrn("urn:li:activity:12"), null);
  const now = Date.UTC(2026, 10, 14, 0, 0, 0);
  assert.equal(R.relTimeToMs("5h • Edited", now), now - 5 * 3600e3);
  assert.equal(R.relTimeToMs("2d", now), now - 2 * 86400e3);
});

test("reposts with different contact details share a fingerprint", () => {
  const body = "Urgent requirement for a Senior Java developer on a 6 month contract, remote, Spring Boot and microservices, C2C ok, start ASAP";
  const a = R.fingerprint(`${body}. Email a@x.com or call +1 201 555 0123`);
  const b = R.fingerprint(`${body}. Email b@y.com or call +1 201 555 0188 #hiring`);
  assert.ok(a && a === b);
  assert.equal(R.fingerprint("Too short"), "");
});

test("contact extraction handles disguised emails, free-mail tags and links", () => {
  const c = R.extractContacts("Mail me: jane.doe (at) gmail (dot) com or sales[at]acme-soft[dot]co.uk. Apply: https://forms.gle/xyz and https://acme-soft.co.uk/careers", []);
  assert.deepEqual(c.emails.map((e) => [e.value, e.kind]), [["sales@acme-soft.co.uk", "company"], ["jane.doe@gmail.com", "free"]]);
  assert.deepEqual(c.links.map((l) => l.kind), ["form", "apply"]);
  assert.equal(c.companyDomain, "acme-soft.co.uk");
});
