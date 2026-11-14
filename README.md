# Freelance Lead Finder (Chrome extension)

Finds fresh freelance and contract software clients every day, looks up business
emails, and drafts outreach that you review and send yourself.

## Install

1. Unzip this folder somewhere permanent.
2. Open `chrome://extensions` and switch on **Developer mode** (top right).
3. Click **Load unpacked** and choose the `freelance-lead-finder` folder.
4. The Settings page opens. Set your run time, skills, name, pitch and (optionally) your Hunter.io key, then **Save settings**.
5. Pin the extension and click **Find leads now** once to test.

## How it works

**Daily run.** At your chosen time it checks RemoteOK, Remotive, Reddit hiring posts
(r/forhire, r/jobbit, r/freelance_forhire by default) and the current Hacker News
"Who is hiring?" and "Seeking freelancer?" threads. It keeps only posts that are recent,
mention freelance/contract/part-time work and at least one of your skills, skips anything
it has shown you before, scores the rest, and notifies you. Chrome must be running; if it
was closed at run time, the run happens the next time Chrome starts.

**LinkedIn.** While you browse your feed or post search results (try searching
"looking for freelance developer"), hiring posts get a green bar with a **Save lead**
button. Profiles get a **Save profile as lead** button. Nothing on LinkedIn is automated:
no scrolling, connecting or messaging.

**Emails and phones.** Emails and phone numbers written in a post are picked up
automatically. **Find email** uses Hunter.io to find a business email for the person
(name + company) or the best-matching contact at the company. Lookups only happen when you
press the button, so free credits last.

**Outreach.** **Copy note, open profile** copies a personalized connection note (kept under
LinkedIn's 300 characters) and opens their profile so you can paste it. **Draft email**
opens a filled-in email in your mail app. Mark leads Contacted / Replied / Won to track your
pipeline; the header warns you when you pass your daily outreach limit.

## Tips

- Lower **Minimum match score** or add skills if you get too few leads; raise it if too many.
- Export your pipeline to CSV from the Pipeline tab.
- LinkedIn changes its page structure often. If the Save lead buttons stop appearing,
  the selectors at the top of `linkedin.js` need updating.
- Reddit occasionally rate-limits. A source that fails shows an error on the Today tab and
  the other sources still run.
- Data stays in your browser (`chrome.storage.local`). Your Hunter key is only sent to Hunter.io.
