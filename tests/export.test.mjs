// Run with: node --test tests/
import { test } from "node:test";
import assert from "node:assert/strict";
import zlib from "node:zlib";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { buildWorkbook, buildCsv, csvCell, buildFile, selectLeads } from "../export.js";
import { colName, excelDate, crc32 } from "../xlsx.js";

function unzip(bytes) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = bytes.length - 22;
  while (dv.getUint32(eocd, true) !== 0x06054b50) eocd--;
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const files = {};
  for (let i = 0; i < count; i++) {
    assert.equal(dv.getUint32(p, true), 0x02014b50);
    const method = dv.getUint16(p + 10, true), crc = dv.getUint32(p + 16, true);
    const csize = dv.getUint32(p + 20, true), usize = dv.getUint32(p + 24, true);
    const nlen = dv.getUint16(p + 28, true), elen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true);
    const off = dv.getUint32(p + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(p + 46, p + 46 + nlen));
    assert.equal(dv.getUint32(off, true), 0x04034b50);
    const start = off + 30 + dv.getUint16(off + 26, true) + dv.getUint16(off + 28, true);
    const data = bytes.subarray(start, start + csize);
    const raw = method === 8 ? zlib.inflateRawSync(data) : Buffer.from(data);
    assert.equal(raw.length, usize, `${name} size`);
    assert.equal(crc32(raw), crc, `${name} crc`);
    files[name] = raw.toString("utf8");
    p += 46 + nlen + elen + clen;
  }
  return files;
}

const now = Date.UTC(2026, 10, 14, 9, 30);
const leads = [
  {
    id: "linkedin:urn:li:activity:1", source: "LinkedIn", classification: "employer", confidence: "high", clientType: "Direct client",
    foundAt: now, postedAt: now - 3600e3, title: "Contract .NET developer", person: "Zoë Müller", headline: "CTO at Fintech GmbH",
    company: "Fintech GmbH", companyDomain: "fintech.de", matched: [".NET / C#", "Cloud / DevOps"], query: "Intent: looking for",
    requirement: { role: "Contract .NET Core developer", engagement: ["Contract"], workMode: ["Remote"], duration: "6 months", rate: "€80/hour", limits: [] },
    contacts: { emails: [{ value: "zoe@fintech.de", kind: "company" }], phones: [{ raw: "+91 98450 12345", e164: "+919845012345", intl: "+91 98450 12345", whatsapp: true }],
      whatsapp: ["+919845012345"], links: [{ url: "https://forms.gle/x", kind: "form" }], preferred: "WhatsApp" },
    url: "https://www.linkedin.com/feed/update/urn:li:activity:1/", profileUrl: "https://www.linkedin.com/in/zoe",
    text: "Looking for a contract .NET developer — 6 months 🚀 <remote> & \"urgent\"", reasons: ["Hiring intent"], status: "new", notes: "=SUM(A1)"
  },
  {
    id: "linkedin:urn:li:activity:2", source: "LinkedIn", classification: "review", confidence: "low", clientType: "Unknown",
    foundAt: now, title: "Maybe a lead", person: "Sam", contacts: { emails: [], phones: [], whatsapp: [], links: [] }, status: "new"
  },
  { id: "linkedin:urn:li:activity:3", source: "LinkedIn", classification: "employer", confidence: "medium", foundAt: now, title: "Dismissed one", status: "dismissed" },
  { id: "remoteok:9", source: "RemoteOK", title: "Old job-board lead", foundAt: now - 5 * 86400e3, email: "jobs@old.io", phone: "+1 201 555 0123", status: "contacted" }
];
const sweeps = [{ id: "sw-1", startedAt: now - 1800e3, finishedAt: now, trigger: "manual", status: "finished",
  stats: { queriesRun: 15, postsRead: 420, added: 23, merged: 4, review: 3, withEmail: 9, withPhone: 5, rejected: { seeker: 40, fulltime: 22 } } }];

test("xlsx helpers", () => {
  assert.equal(colName(0), "A");
  assert.equal(colName(25), "Z");
  assert.equal(colName(26), "AA");
  assert.equal(colName(701), "ZZ");
  assert.equal(colName(702), "AAA");
  const serial = excelDate(new Date(2026, 0, 1, 12, 0).getTime());
  assert.equal(serial, 46023.5);
});

test("workbook has the expected parts, sheets, links and text cells", async () => {
  const { bytes, count, reviewCount } = await buildWorkbook({ leads, sweeps, reasonText: { seeker: "Job seeker" } });
  assert.equal(count, 2);
  assert.equal(reviewCount, 1);
  const files = unzip(bytes);
  for (const f of ["[Content_Types].xml", "_rels/.rels", "xl/workbook.xml", "xl/_rels/workbook.xml.rels", "xl/styles.xml",
    "xl/worksheets/sheet1.xml", "xl/worksheets/sheet2.xml", "xl/worksheets/sheet3.xml", "xl/worksheets/sheet4.xml"]) assert.ok(files[f], `missing ${f}`);
  assert.match(files["xl/workbook.xml"], /name="Leads".*name="Contacts".*name="Needs review".*name="Sweep log"/s);
  const s1 = files["xl/worksheets/sheet1.xml"];
  assert.match(s1, /<pane ySplit="1"/);
  assert.match(s1, /Zoë Müller/);
  assert.match(s1, /t="inlineStr"[^>]*><is><t xml:space="preserve">\+91 98450 12345</);
  assert.match(s1, /&lt;remote&gt; &amp; &quot;urgent&quot;/);
  assert.match(s1, /<autoFilter ref="A1:/);
  assert.ok(!/Dismissed one/.test(s1), "dismissed leads are left out");
  assert.match(s1, /Old job-board lead/);
  assert.match(files["xl/worksheets/_rels/sheet1.xml.rels"], /Target="https:\/\/www\.linkedin\.com\/feed\/update\/urn:li:activity:1\/" TargetMode="External"/);
  assert.match(files["xl/worksheets/_rels/sheet1.xml.rels"], /https:\/\/wa\.me\/919845012345/);
  const contacts = files["xl/worksheets/sheet2.xml"];
  assert.match(contacts, />WhatsApp</);
  assert.match(contacts, /zoe@fintech\.de/);
  assert.match(contacts, /jobs@old\.io/);
  assert.match(files["xl/worksheets/sheet3.xml"], /Maybe a lead/);
  assert.match(files["xl/worksheets/sheet4.xml"], /Job seeker: 40; fulltime: 22/);
  fs.writeFileSync(path.join(os.tmpdir(), "flf-test-workbook.xlsx"), bytes);
});

test("daily file only has that day's leads and is skipped when empty", async () => {
  const day = new Date(now).toISOString().slice(0, 10);
  const f = await buildFile("daily", { leads, sweeps, day });
  assert.ok(f.filename.endsWith(`daily/LinkedIn-Leads-${day}.xlsx`));
  assert.equal(f.count, 1);
  assert.equal(await buildFile("daily", { leads, sweeps, day: "2001-01-01" }), null);
  assert.equal(selectLeads(leads, null).leads.length, 2);
});

test("CSV has a BOM and blocks formula injection", () => {
  const csv = buildCsv(leads.slice(0, 1));
  assert.ok(csv.startsWith("﻿Captured,Posted,"));
  assert.match(csv, /"'=SUM\(A1\)"|'=SUM\(A1\)/);
  assert.equal(csvCell("+91 98450"), "'+91 98450");
  assert.equal(csvCell('a "b", c'), '"a ""b"", c"');
});
