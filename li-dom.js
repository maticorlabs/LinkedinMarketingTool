/* Freelance Lead Finder: reading LinkedIn pages.
   Finds posts on the page and turns each one into a plain object (author, text, links,
   post ID). Every LinkedIn-specific selector lives in SEL with fallbacks, so when LinkedIn
   changes its layout only this block needs updating. Content script; read-only. */
(function (root) {
  "use strict";

  const SEL = {
    // Post containers, most specific first.
    post: [
      'div[data-urn^="urn:li:activity:"]',
      'div[data-urn^="urn:li:ugcPost:"]',
      'div[data-urn^="urn:li:share:"]',
      'div[data-id^="urn:li:activity:"]',
      'div[data-id^="urn:li:ugcPost:"]',
      '[data-chameleon-result-urn^="urn:li:activity:"]',
      '[data-chameleon-result-urn^="urn:li:ugcPost:"]',
      '[data-view-name="feed-full-update"]'
    ],
    text: [
      ".update-components-text",
      ".feed-shared-inline-show-more-text",
      ".feed-shared-update-v2__description",
      ".feed-shared-update-v2__commentary",
      ".update-components-update-v2__commentary",
      '[data-view-name="feed-commentary"]',
      '[data-test-id="main-feed-activity-card__commentary"]'
    ],
    actor: [".update-components-actor", ".feed-shared-actor", '[data-view-name="feed-actor"]'],
    actorName: [
      '.update-components-actor__title span[aria-hidden="true"]',
      '.update-components-actor__name span[aria-hidden="true"]',
      ".update-components-actor__title",
      ".update-components-actor__name",
      ".feed-shared-actor__name",
      ".feed-shared-actor__title"
    ],
    actorDesc: [
      '.update-components-actor__description span[aria-hidden="true"]',
      ".update-components-actor__description",
      ".feed-shared-actor__description"
    ],
    actorSub: [
      '.update-components-actor__sub-description span[aria-hidden="true"]',
      ".update-components-actor__sub-description",
      ".feed-shared-actor__sub-description"
    ],
    actorLink: [
      "a.update-components-actor__meta-link",
      "a.update-components-actor__image",
      "a.update-components-actor__container-link",
      '.update-components-actor a[href*="/in/"]',
      '.update-components-actor a[href*="/company/"]',
      ".feed-shared-actor a"
    ],
    header: [".update-components-header", ".feed-shared-header"],
    image: [".update-components-image", ".feed-shared-image", ".update-components-linkedin-video", ".update-components-document", ".feed-shared-document"],
    noResults: [".search-reusable-search-no-results", ".search-no-results", '[data-test-search-no-results]'],
    showMore: ["button.scaffold-finite-scroll__load-button", "main button.artdeco-button--muted"]
  };
  const POST_SEL = SEL.post.join(",");
  const TEXT_SEL = SEL.text.join(",");
  const URN_RE = /urn:li:(?:activity|ugcPost|share):\d{10,}/;

  const first = (el, sels) => { for (const s of sels) { const n = el.querySelector(s); if (n) return n; } return null; };
  const firstLine = (s) => String(s || "").split("\n").map((x) => x.trim()).find(Boolean) || "";
  const textFirst = (el, sels) => { for (const s of sels) { const n = el.querySelector(s); const t = n && n.innerText && n.innerText.trim(); if (t) return t; } return ""; };

  function cleanUrl(href) {
    if (!href) return "";
    try {
      const u = new URL(href, location.origin);
      if (/linkedin\.com$/.test(u.hostname) && u.pathname.startsWith("/redir/redirect")) {
        const target = u.searchParams.get("url");
        if (target) return target;
      }
      if (/linkedin\.com$/.test(u.hostname)) return u.origin + u.pathname.replace(/\/+$/, "/");
      return u.href;
    } catch (e) { return ""; }
  }

  // Visible text with line breaks, without screen-reader duplicates or button labels.
  function textOf(el) {
    if (!el) return "";
    const out = [];
    const walk = (n) => {
      if (n.nodeType === 3) { out.push(n.nodeValue); return; }
      if (n.nodeType !== 1) return;
      const tag = n.tagName;
      if (tag === "BR") { out.push("\n"); return; }
      if (tag === "BUTTON" || tag === "SCRIPT" || tag === "STYLE" || tag === "svg" || (n.classList && n.classList.contains("visually-hidden"))) return;
      for (const c of n.childNodes) walk(c);
      if (/^(?:P|DIV|LI|H[1-6]|UL|OL)$/.test(tag)) out.push("\n");
    };
    walk(el);
    return out.join("").replace(/[ \t ]+/g, " ").replace(/ *\n */g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  }

  function findPosts(scope) {
    const doc = scope || document;
    const all = [...doc.querySelectorAll(POST_SEL)];
    // Keep the outermost container only (a repost contains the original post inside it).
    return all.filter((el) => !(el.parentElement && el.parentElement.closest(POST_SEL)));
  }

  function urnOf(el) {
    for (const attr of ["data-urn", "data-id", "data-chameleon-result-urn"]) {
      const v = el.getAttribute(attr);
      const m = v && v.match(URN_RE);
      if (m) return m[0];
    }
    const inner = el.querySelector('[data-urn*="urn:li:activity:"], [data-urn*="urn:li:ugcPost:"], [data-id*="urn:li:activity:"]');
    if (inner) { const m = (inner.getAttribute("data-urn") || inner.getAttribute("data-id") || "").match(URN_RE); if (m) return m[0]; }
    const a = el.querySelector('a[href*="/feed/update/urn:li:"]');
    if (a) { const m = decodeURIComponent(a.getAttribute("href") || "").match(URN_RE); if (m) return m[0]; }
    return "";
  }

  function cleanName(s) {
    return firstLine(s)
      .replace(/\s*[•·]\s*(?:1st|2nd|3rd\+?|Following|Follow|Author|Premium|Verified).*$/i, "")
      .replace(/\s*(?:View .* profile|Verified|Premium)$/i, "")
      .trim();
  }

  function authorOf(post) {
    const actor = first(post, SEL.actor) || post;
    const linkEl = first(actor, SEL.actorLink) || actor.querySelector('a[href*="/in/"], a[href*="/company/"], a[href*="/showcase/"]');
    const profileUrl = linkEl ? cleanUrl(linkEl.href) : "";
    const type = /\/(?:company|showcase|school)\//.test(profileUrl) ? "company" : "person";
    const name = cleanName(textFirst(actor, SEL.actorName)) || cleanName(linkEl && linkEl.innerText);
    const headline = firstLine(textFirst(actor, SEL.actorDesc));
    const sub = textFirst(actor, SEL.actorSub);
    return { name, headline, profileUrl, type, sub };
  }

  function linksIn(els) {
    const links = [], mentions = [];
    for (const el of els) {
      for (const a of el.querySelectorAll("a[href]")) {
        const href = cleanUrl(a.getAttribute("href"));
        if (!href) continue;
        const text = (a.innerText || "").trim();
        if (/linkedin\.com\/(?:feed\/hashtag|search\/results)/.test(href)) continue;
        const m = href.match(/linkedin\.com\/(in|company|showcase|school)\//);
        if (m) { mentions.push({ name: text, url: href, type: m[1] === "in" ? "person" : "company" }); continue; }
        links.push({ href, text });
      }
    }
    return { links, mentions };
  }

  function parsePost(el) {
    if (!el) return null;
    const texts = [...el.querySelectorAll(TEXT_SEL)].filter((t) => !t.parentElement || !t.parentElement.closest(TEXT_SEL));
    let text = textOf(texts[0]);
    // A short comment on top of a shared post: include the shared post's text too.
    if (texts.length > 1 && text.length < 160) text = [text, textOf(texts[1])].filter(Boolean).join("\n\n");
    const author = authorOf(el);
    const urn = urnOf(el);
    const header = first(el, SEL.header);
    const headerText = header ? firstLine(header.innerText) : "";
    let reposter = null;
    if (header && /\breposted\b|\bshared\b/i.test(headerText)) {
      const a = header.querySelector('a[href*="/in/"], a[href*="/company/"]');
      reposter = { name: cleanName(headerText.replace(/\s+(?:reposted|shared) this.*$/i, "")), profileUrl: a ? cleanUrl(a.href) : "" };
    }
    const { links, mentions } = linksIn(texts.slice(0, 2));
    const job = el.querySelector('a[href*="/jobs/view/"]');
    const sub = author.sub || "";
    const rel = sub.match(/\b(\d+\s?(?:mo|yr|y|w|d|h|m|s))\b/);
    return {
      urn,
      postUrl: urn ? `https://www.linkedin.com/feed/update/${urn}/` : "",
      text,
      author: { name: author.name, headline: author.headline, profileUrl: author.profileUrl, type: author.type },
      reposter,
      links,
      mentions,
      jobCard: job ? { url: cleanUrl(job.href), title: firstLine(job.innerText) } : null,
      promoted: /\bPromoted\b/.test(sub) || /\bPromoted\b/.test(headerText),
      relTime: rel ? rel[1] : "",
      hasImage: !!first(el, SEL.image),
      pageUrl: location.href.split("#")[0]
    };
  }

  function pageKind() {
    const p = location.pathname;
    if (p.startsWith("/search/results/content")) return "search-posts";
    if (p.startsWith("/feed/update/") || /^\/posts\//.test(p)) return "post";
    if (p.startsWith("/feed")) return "feed";
    if (/^\/company\/[^/]+\/posts/.test(p)) return "company-posts";
    if (/^\/in\/[^/]+\/?$/.test(p)) return "profile";
    return "other";
  }

  // Returns a reason when LinkedIn is blocking normal use, else "".
  function detectBlock() {
    const p = location.pathname;
    if (p.startsWith("/checkpoint")) return "checkpoint";
    if (/^\/(?:uas\/login|login|authwall|signup)/.test(p)) return "login";
    if (document.querySelector('iframe[src*="captcha"], #captcha-internal, [id*="captcha" i]')) return "captcha";
    const main = document.querySelector("main") || document.body;
    const t = (main && main.innerText ? main.innerText.slice(0, 4000) : "").toLowerCase();
    if (/reached the (?:weekly|monthly|commercial use) (?:search )?limit|commercial use limit/.test(t)) return "limit";
    if (/quick security check|let's do a quick security check|verify (?:that )?you(?:'re| are) (?:a )?human/.test(t)) return "captcha";
    if (/your account (?:has been|is) (?:temporarily )?restricted|we've restricted your account/.test(t)) return "restricted";
    if (/too many requests/.test(t)) return "limit";
    return "";
  }

  function noResults() {
    if (first(document, SEL.noResults)) return true;
    const main = document.querySelector("main");
    return !!(main && /\bNo results found\b/i.test(main.innerText.slice(0, 3000)));
  }

  function findShowMore() {
    for (const s of SEL.showMore) {
      const b = document.querySelector(s);
      if (b && b.offsetParent && /^(?:show more results|see more results|load more|show more)$/i.test((b.innerText || "").trim())) return b;
    }
    return [...document.querySelectorAll("main button")].find((b) => b.offsetParent && /^(?:show more results|see more results|load more)$/i.test((b.innerText || "").trim())) || null;
  }

  // Loads more results: clicks LinkedIn's "Show more results" button if there is one, else scrolls.
  function scrollMore() {
    const btn = findShowMore();
    if (btn) { btn.click(); return "clicked"; }
    const posts = findPosts();
    const last = posts[posts.length - 1];
    if (last) last.scrollIntoView({ block: "end" });
    window.scrollBy(0, Math.round(window.innerHeight * 0.9));
    return "scrolled";
  }

  root.FLFDom = { SEL, findPosts, parsePost, textOf, urnOf, detectBlock, noResults, scrollMore, pageKind, cleanUrl };
})(globalThis);
