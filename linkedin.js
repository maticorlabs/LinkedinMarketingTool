// Runs on LinkedIn pages. Two modes:
// - Browse: posts you scroll past are checked; clear employer posts are saved automatically
//   and the rest get a "Save lead" button. Nothing is clicked for you.
// - Sweep: in the window the extension opened for a sweep, the background worker asks this
//   script to read the visible posts and load more results, one step at a time.
// It never likes, comments, connects, messages or opens profiles.
(() => {
  const D = globalThis.FLFDom;
  if (!D || globalThis.__flfLoaded) return;
  globalThis.__flfLoaded = true;

  let mode = "browse";
  let opts = { autoSave: true, showSkipped: false };
  const handled = new WeakSet();
  const sweepSeen = new Set();
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  async function bg(msg) {
    try { return await chrome.runtime.sendMessage(msg); }
    catch (e) { return { error: String((e && e.message) || e) }; }
  }

  // ---------- Sweep steps (driven by the background worker) ----------
  chrome.runtime.onMessage.addListener((msg, _sender, send) => {
    if (msg && msg.type === "sweep:step") { step(msg).then(send, (e) => send({ error: String(e) })); return true; }
    if (msg && msg.type === "li:ping") { send({ ok: true, kind: D.pageKind(), posts: D.findPosts().length }); return false; }
    return false;
  });

  async function step({ wait = 4000 }) {
    let block = D.detectBlock();
    if (block) return { block };
    const started = Date.now();
    while (Date.now() - started < wait) {
      if (D.findPosts().length || D.noResults()) break;
      await sleep(600);
      block = D.detectBlock();
      if (block) return { block };
    }
    if (!D.findPosts().length) {
      if (D.noResults()) return { noResults: true, posts: [] };
      return { posts: [], visible: 0, layoutProblem: wait >= 15000 };
    }
    const posts = [];
    for (const el of D.findPosts()) {
      const p = D.parsePost(el);
      if (!p || !p.text) continue;
      const key = p.urn || p.text.slice(0, 200);
      if (sweepSeen.has(key)) continue;
      sweepSeen.add(key);
      posts.push(p);
    }
    const action = D.scrollMore();
    return { posts, visible: D.findPosts().length, action };
  }

  // ---------- Browse mode ----------
  function bar(el, kind, label, buttonText, onClick) {
    el.querySelector(":scope > .flf-bar")?.remove();
    const b = document.createElement("div");
    b.className = `flf-bar flf-${kind}`;
    const tag = document.createElement("span");
    tag.className = "flf-tag";
    tag.textContent = label;
    b.append(tag);
    if (buttonText) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "flf-btn";
      btn.textContent = buttonText;
      btn.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); onClick(btn, tag); });
      b.append(btn);
    }
    el.prepend(b);
    if (kind !== "skipped") el.classList.add("flf-highlight");
  }

  async function saveFrom(post, btn, tag) {
    btn.disabled = true;
    btn.textContent = "Saving…";
    const res = await bg({ type: "li:save", post });
    if (res && res.error) { btn.disabled = false; btn.textContent = /context invalidated/i.test(res.error) ? "Reload the page" : "Try again"; return; }
    btn.textContent = res && res.added === false ? "Already saved" : "Saved";
    btn.classList.add("flf-done");
    tag.textContent = "Saved as a lead";
  }

  async function handle(el) {
    if (handled.has(el)) return;
    const post = D.parsePost(el);
    if (!post || !post.text) return; // not rendered yet; the observer tries again
    handled.add(el);
    const res = await bg({ type: "li:classify", post });
    if (!res || res.error) return;
    const who = [res.clientType && res.clientType !== "Unknown" ? res.clientType : "", res.confidence ? `${res.confidence} confidence` : ""].filter(Boolean).join(" · ");
    if (res.saved) {
      bar(el, "saved", `Saved lead${who ? ` · ${who}` : ""}`);
    } else if (res.label === "employer" || res.label === "review") {
      bar(el, "possible", `${res.label === "review" ? "Maybe a client" : "Looks like a client"}${who ? ` · ${who}` : ""}`, "Save lead", (btn, tag) => saveFrom(post, btn, tag));
    } else if (res.label === "rejected" && opts.showSkipped) {
      bar(el, "skipped", `Skipped: ${res.reasonText || res.reason}`, "Save anyway", (btn, tag) => saveFrom(post, btn, tag));
    }
  }

  function profileButton() {
    const onProfile = /^\/in\/[^/]+\/?$/.test(location.pathname);
    let fab = document.getElementById("flf-fab");
    if (!onProfile) { fab?.remove(); return; }
    if (fab && fab.dataset.path === location.pathname) return;
    fab?.remove();
    fab = document.createElement("button");
    fab.id = "flf-fab";
    fab.type = "button";
    fab.className = "flf-btn flf-fab";
    fab.dataset.path = location.pathname;
    fab.textContent = "Save profile as lead";
    fab.addEventListener("click", async () => {
      const person = document.querySelector("main h1")?.innerText?.trim() || "";
      const headline = document.querySelector("main .text-body-medium")?.innerText?.trim() || "";
      const about = document.querySelector('#about ~ div .inline-show-more-text, section:has(#about) .inline-show-more-text')?.innerText?.trim() || "";
      fab.disabled = true;
      fab.textContent = "Saving…";
      const res = await bg({ type: "li:saveProfile", profile: { person, headline, profileUrl: location.origin + location.pathname, about: about.slice(0, 2000) } });
      fab.textContent = res?.error ? "Couldn't save" : res?.added ? "Saved" : "Already saved";
      fab.classList.add("flf-done");
    });
    document.body.appendChild(fab);
  }

  let timer = null;
  function scan() {
    timer = null;
    if (mode !== "browse") return;
    for (const el of D.findPosts()) handle(el);
    profileButton();
  }

  (async () => {
    const res = await bg({ type: "li:hello", url: location.href });
    if (res && res.sweep) { mode = "sweep"; return; }
    if (res && res.opts) opts = res.opts;
    new MutationObserver(() => { if (!timer) timer = setTimeout(scan, 500); }).observe(document.body, { childList: true, subtree: true });
    scan();
  })();
})();
