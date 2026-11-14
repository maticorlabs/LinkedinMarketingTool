// LinkedIn layout check. Open a LinkedIn post search in Chrome while signed in, press F12,
// open the Console tab, paste this whole file and press Enter. The report is copied to
// your clipboard; paste it back to the developer. It only reads the page.
(() => {
  const SEL = {
    post: ['div[data-urn^="urn:li:activity:"]', 'div[data-urn^="urn:li:ugcPost:"]', 'div[data-urn^="urn:li:share:"]', 'div[data-id^="urn:li:activity:"]', 'div[data-id^="urn:li:ugcPost:"]', '[data-chameleon-result-urn^="urn:li:activity:"]', '[data-chameleon-result-urn^="urn:li:ugcPost:"]', '[data-view-name="feed-full-update"]'],
    text: [".update-components-text", ".feed-shared-inline-show-more-text", ".feed-shared-update-v2__description", ".feed-shared-update-v2__commentary", ".update-components-update-v2__commentary", '[data-view-name="feed-commentary"]'],
    actor: [".update-components-actor", ".feed-shared-actor", '[data-view-name="feed-actor"]'],
    actorName: ['.update-components-actor__title span[aria-hidden="true"]', ".update-components-actor__title", ".update-components-actor__name"],
    actorDesc: ['.update-components-actor__description span[aria-hidden="true"]', ".update-components-actor__description"],
    actorSub: ['.update-components-actor__sub-description span[aria-hidden="true"]', ".update-components-actor__sub-description"]
  };
  const counts = {};
  for (const [k, list] of Object.entries(SEL)) counts[k] = list.map((s) => [s, document.querySelectorAll(s).length]).filter(([, n]) => n);
  const urnAttrs = {};
  for (const el of document.querySelectorAll("*")) for (const a of el.attributes) if (/urn:li:(activity|ugcPost|share):\d/.test(a.value)) urnAttrs[a.name] = (urnAttrs[a.name] || 0) + 1;
  const viewNames = {};
  document.querySelectorAll("[data-view-name]").forEach((e) => { const v = e.getAttribute("data-view-name"); viewNames[v] = (viewNames[v] || 0) + 1; });
  const postLinks = document.querySelectorAll('a[href*="/feed/update/urn:li:"]').length;
  const outline = (el, depth) => {
    if (!el || depth > 7) return null;
    const attrs = [...el.attributes].filter((a) => /^(class|data-|aria-label|role|href)/.test(a.name)).map((a) => `${a.name}="${String(a.value).slice(0, 80)}"`).join(" ");
    const kids = [...el.children].slice(0, 6).map((c) => outline(c, depth + 1)).filter(Boolean);
    const own = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.nodeValue.trim()).join(" ").slice(0, 60);
    return { tag: el.tagName.toLowerCase(), attrs, text: own || undefined, kids: kids.length ? kids : undefined };
  };
  const firstPost = document.querySelector(SEL.post.join(",")) || (document.querySelector('a[href*="/feed/update/urn:li:"]') || {}).closest?.("li, article, div[class]");
  const main = document.querySelector("main");
  const report = {
    url: location.pathname + location.search.slice(0, 200),
    counts, urnAttrs, viewNames, postLinks,
    mainTextStart: main ? main.innerText.slice(0, 1500) : "",
    firstPostOutline: firstPost ? outline(firstPost, 0) : null
  };
  const out = JSON.stringify(report, null, 1);
  try { copy(out); console.log("Report copied to the clipboard (" + out.length + " characters). Paste it back in the chat."); } catch { console.log(out); }
})();
