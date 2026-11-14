# Freelance Lead Finder (Chrome extension) v1.1

Finds fresh LinkedIn posts from companies and people who want to hire a contractor,
freelancer or software company. It keeps the poster's email, phone, WhatsApp and the
requirement details, and saves everything to Excel for your sales team.

## Install or update

1. Open `chrome://extensions` and switch on **Developer mode** (top right).
2. Click **Load unpacked** and choose the `freelance-lead-finder` folder. If it's already
   installed, press the reload icon on its card instead.
3. In Chrome settings > Downloads, turn off **Ask where to save each file before downloading**
   so the Excel files save without a prompt.
4. Sign in to LinkedIn in the same Chrome profile.

## How it finds leads

**LinkedIn sweep** (LinkedIn tab > Start LinkedIn sweep, or the popup). The extension opens a
separate window and runs LinkedIn post searches limited to the past 24 hours, newest first.
It reads the posts, scrolls a few times, then moves to the next search after a pause. There
are 23 built-in searches: hiring intent (for example "looking for a freelance developer",
"need a software development company", RFPs, C2C requirements) and stacks (Python, .NET/C#,
Java, React/Angular/Vue, Node/full stack, PHP/WordPress/Shopify, mobile, AI/LLM,
RAG/multi-agent, DevOps/cloud, data, Salesforce/ServiceNow/SAP/Dynamics, QA, Go/Rust/C++).
Each sweep runs the next ones in rotation. You can add your own searches.

**While you browse.** On any LinkedIn page, posts are checked as you scroll. Clear employer
posts are saved automatically (green bar). Possible clients get a **Save lead** button.

**Employer filter.** Every post is classified:
- *Employer*: someone hiring (direct client, company page, or recruiter/staffing firm) for
  contract, freelance, C2C, part-time, hourly, fixed-price or outsourced software work.
- *Needs review*: mixed signals. Approve or reject these in the LinkedIn tab.
- *Rejected*: job seekers and #OpenToWork posts, freelancers and agencies advertising
  services, bench/hotlists, training adverts, full-time-only jobs, non-software work,
  unpaid/equity-only work, and promoted posts.

What follows "looking for" decides it: "looking for a .NET developer" is an employer,
"looking for contract roles" is a job seeker. Only the post itself is read, never the
comments, which is where job seekers leave their emails. Every lead shows why it was picked,
and the newest 300 rejected posts are kept with the reason so you can rescue any mistakes.

**What's captured**
- Role, tech stack, contract type, remote/hybrid/onsite, location, duration, rate, experience.
- Visa or location limits ("USC/GC only", "No C2C").
- All emails, including disguised ones like `name [at] company [dot] com`.
- Phones validated and stored in international format, plus WhatsApp numbers and links.
- Apply links, forms, and the poster's name, headline, profile and company.
- The exact post time.
- Reposts of the same requirement are merged into one lead.

## Excel files

Saved under your Downloads folder:
- `LeadFinder/LinkedIn-Leads.xlsx`: all leads, rewritten after every sweep and when you press
  **Update Excel now**. Sheets: Leads, Contacts (one row per email or phone, for mail merge
  or a dialer), Needs review, Sweep log.
- `LeadFinder/daily/LinkedIn-Leads-YYYY-MM-DD.xlsx`: that day's leads.
- **Export CSV** saves a CSV with the same columns.

If the master file is open in Excel, a timestamped copy is saved instead. Edit statuses,
notes and follow-up dates in the dashboard; the Excel file is a snapshot.

## Staying safe

- **Your LinkedIn account.** LinkedIn's User Agreement doesn't allow automated collection,
  including by extensions. The sweep keeps to daily caps (default 2 sweeps, 40 searches,
  8 scrolls per search). It pauses between searches. It stops immediately and notifies you
  if LinkedIn shows a sign-in page, a security check or a limit message; it never tries to
  get past them. Scrolling and "Show more results" are its only page actions. It never
  likes, comments, connects, messages or opens profiles. Browse mode carries the least risk.
- **Outreach.** Cold email needs your real identity and an easy opt-out (CAN-SPAM, GDPR).
  Only message on WhatsApp people who asked to be contacted there. Use the "Do not contact"
  status for anyone who says no; those leads are left out of the Contacts sheet.

## When LinkedIn changes its layout

If sweeps stop finding posts ("No posts could be read on two searches"), update the
selectors in the `SEL` block at the top of `li-dom.js`.

## For developers

- `li-rules.js`: searches, classifier, requirement and contact extraction (pure functions).
- `li-dom.js` and `linkedin.js`: read LinkedIn pages (content scripts).
- `sweep.js`: sweep engine. `leads.js`: turns posts into leads.
- `store.js`: IndexedDB storage, which will later sync to a database.
- `export.js`, `xlsx.js`, `offscreen.js`, `exporter.js`: Excel and CSV.
- `vendor/libphonenumber-min.js`: libphonenumber-js 1.13.16 (MIT).

Run the tests (Node 18+):

```bash
node --test "tests/*.test.mjs"
```

`tests/fixtures/posts.mjs` holds labelled example posts. When the filter gets a real post
wrong, add it there (anonymised) with the right label, then adjust `li-rules.js` until the
tests pass. `tests/preview.html` renders the dashboard with fake data when the folder is
served over http.

The RemoteOK, Remotive, Reddit and Hacker News fetchers are still in `background.js`. They
are switched off in v1.1 and will return in the next version.
