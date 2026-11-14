// Runs only on pages you open on LinkedIn. It reads what is already on screen,
// flags posts that look like someone hiring a freelancer or contractor, and adds
// a "Save lead" button. It never scrolls, clicks, connects or messages for you.
(() => {
  const HIRING_RE = /\b(looking for|hiring|need(?:ed|s)?|seeking|searching for|in search of|recommend(?:ations?)?(?: for)?|anyone know)\b[^.!?\n]{0,70}\b(freelanc\w*|contract\w*|developers?|engineers?|devs?|programmers?|coders?|consultants?|agenc(?:y|ies)|tech partner)\b/i;
  const POST_SEL = 'div[data-urn^="urn:li:activity:"], div[data-urn^="urn:li:ugcPost:"], div[data-urn^="urn:li:share:"]';
  const TEXT_SEL = [".update-components-text", ".feed-shared-inline-show-more-text", ".feed-shared-text", ".update-components-update-v2__commentary"];
  const NAME_SEL = ['.update-components-actor__title span[aria-hidden="true"]', '.update-components-actor__name span[aria-hidden="true"]', ".update-components-actor__title", ".feed-shared-actor__name"];
  const HEAD_SEL = ['.update-components-actor__description span[aria-hidden="true"]', ".update-components-actor__description", ".feed-shared-actor__description"];

  const firstText = (root, sels) => {
    for (const s of sels) { const n = root.querySelector(s); const t = n?.innerText?.trim(); if (t) return t; }
    return "";
  };

  async function send(lead, btn) {
    btn.disabled = true; btn.textContent = "Saving…";
    try {
      const res = await chrome.runtime.sendMessage({ type: "saveLinkedInLead", lead });
      btn.textContent = res?.error ? "Couldn't save" : res?.added ? "Saved" : "Already saved";
      btn.classList.add("flf-done");
    } catch {
      btn.textContent = "Reload the page"; btn.disabled = false;
    }
  }

  function processPost(post) {
    if (post.dataset.flfDone || post.parentElement?.closest(POST_SEL)) return;
    const text = firstText(post, TEXT_SEL);
    if (!text) return; // not rendered yet; the observer will try again
    post.dataset.flfDone = "1";
    if (!HIRING_RE.test(text)) return;

    const person = firstText(post, NAME_SEL).split("\n")[0].trim();
    const headline = firstText(post, HEAD_SEL).split("\n")[0].trim();
    const link = post.querySelector('a.update-components-actor__meta-link, a.update-components-actor__image, a[href*="/in/"], a[href*="/company/"]');
    const profileUrl = link ? link.href.split("?")[0] : "";
    const urn = post.getAttribute("data-urn") || "";
    const postUrl = urn ? `https://www.linkedin.com/feed/update/${urn}/` : location.href.split("?")[0];

    const bar = document.createElement("div");
    bar.className = "flf-bar";
    const tag = document.createElement("span");
    tag.className = "flf-tag";
    tag.textContent = "Looks like a possible client";
    const btn = document.createElement("button");
    btn.type = "button"; btn.className = "flf-btn"; btn.textContent = "Save lead";
    btn.addEventListener("click", (e) => {
      e.preventDefault(); e.stopPropagation();
      send({ person, headline, profileUrl, postUrl, urn, snippet: text.slice(0, 600) }, btn);
    });
    bar.append(tag, btn);
    post.prepend(bar);
    post.classList.add("flf-highlight");
  }

  function profileButton() {
    const onProfile = /^\/in\/[^/]+\/?$/.test(location.pathname);
    let fab = document.getElementById("flf-fab");
    if (!onProfile) { fab?.remove(); return; }
    if (fab && fab.dataset.path === location.pathname) return;
    fab?.remove();
    fab = document.createElement("button");
    fab.id = "flf-fab"; fab.type = "button"; fab.className = "flf-btn flf-fab";
    fab.dataset.path = location.pathname; fab.textContent = "Save profile as lead";
    fab.addEventListener("click", () => {
      const person = document.querySelector("main h1")?.innerText?.trim() || "";
      const headline = document.querySelector("main .text-body-medium")?.innerText?.trim() || "";
      const about = document.querySelector('#about ~ div .inline-show-more-text, section:has(#about) .inline-show-more-text')?.innerText?.trim() || "";
      send({ person, headline, profileUrl: location.origin + location.pathname, snippet: about.slice(0, 600) || headline }, fab);
    });
    document.body.appendChild(fab);
  }

  let timer = null;
  function scan() {
    timer = null;
    document.querySelectorAll(POST_SEL).forEach(processPost);
    profileButton();
  }
  new MutationObserver(() => { if (!timer) timer = setTimeout(scan, 400); })
    .observe(document.body, { childList: true, subtree: true });
  scan();
})();
