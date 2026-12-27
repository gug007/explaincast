// A web target: a page (a URL, or a local HTML file for an idea with nothing
// else to show) in headless Chromium, recorded through its own screencast, so a
// take touches neither the screen, the pointer nor the keyboard.
const path = require("path");
const { pathToFileURL } = require("url");
const { chromium, CHROME } = require("./browser");
const fs = require("fs");
const { Stage, label, jerk, coversNamed } = require("./stage");
const { sleep } = require("./words");
const { ZOOM } = require("./layout");
const { OVERLAY_CSS, CURSOR_SVG, HOTSPOT, installStage } = require("./overlay");
const { mockRoutes } = require("./fixtures");
const { qualityOf } = require("./quality");
const { MAC } = require("./platform");
const { drawBar, barGraph, emulate, finger, FINGER, installFinger, topOfPage } = require("./phone");

// A Mac's delete key is what a PC calls Backspace, and a PC has a Delete too.
const KEY_NAMES = { cmd: "Meta", shift: "Shift", alt: "Alt", ctrl: "Control", return: "Enter", enter: "Enter", esc: "Escape", escape: "Escape", tab: "Tab", space: "Space", backspace: "Backspace", delete: MAC ? "Backspace" : "Delete", down: "ArrowDown", up: "ArrowUp" };

class Screencast {
  latest = null;
  frames = 0;
  failed = null;
  changedAt = 0;

  constructor(page, size, onFrame) {
    this.page = page;
    this.size = size;
    this.onFrame = onFrame;
  }

  async start() {
    await this.page.screencast.start({
      size: this.size,
      quality: 92,
      onFrame: (f) => {
        const data = Buffer.from(f.data);
        if (!this.latest?.equals(data)) this.changedAt = Date.now();
        this.latest = data;
        this.frames++;
        this.onFrame(f);
      },
    });
    return this;
  }

  async stop() {
    if (this.stopped) return;
    this.stopped = true;
    await this.page.screencast.stop();
  }
}

// In the page: the control under the drawn pointer's tip, with its name and
// size, or null when the pointer is hidden or on no control. The pointer,
// its ring and the card take no hits, so they never answer for what is under
// them.
function controlAt({ x, y }) {
  const cur = document.getElementById("explaincast-cursor");
  if (!cur || cur.style.visibility === "hidden" || getComputedStyle(cur).display === "none") return null;
  const hit = document.elementFromPoint(x, y);
  const control = hit?.closest("button, a[href], input, select, textarea, summary, label, [role=button], [role=link], [role=tab], [role=menuitem], [role=checkbox], [role=radio], [role=switch], [role=option]");
  if (!control) return null;
  const r = control.getBoundingClientRect();
  const name = (control.getAttribute("aria-label") || control.innerText || control.value || control.getAttribute("title") || "").trim().replace(/\s+/g, " ");
  return { name, w: r.width, h: r.height };
}

// In the page: whether something is still moving, a finite animation or
// transition, an idea page's step that has not finished, or in a quick take a
// timer about to go off (watchTimers).
function busy() {
  const moving = document.getAnimations().some((a) => a.playState === "running" && Number.isFinite(a.effect?.getTiming?.().iterations ?? 1));
  return moving || !!window.stage?.busy?.() || !!window.__lcTimers?.();
}

// In the page, before its own scripts: counts the one-off timers due within
// `soonMs`, which a page uses for what comes next ("Saving…" and then
// "Saved"). One set by another timer is a loop, such as a poll, and is left
// out.
function watchTimers(soonMs) {
  const { setTimeout: set, clearTimeout: clear } = window;
  const due = new Set();
  let inTimer = false;
  window.setTimeout = (fn, ms, ...args) => {
    if (typeof fn !== "function" || inTimer || ms > soonMs) {
      const looped = typeof fn !== "function" ? fn : (...a) => {
        const was = inTimer;
        inTimer = true;
        try { return fn.apply(window, a); } finally { inTimer = was; }
      };
      return set.call(window, looped, ms, ...args);
    }
    const id = set.call(window, (...a) => {
      due.delete(id);
      inTimer = true;
      try { return fn.apply(window, a); } finally { inTimer = false; }
    }, ms, ...args);
    due.add(id);
    return id;
  };
  window.clearTimeout = (id) => {
    due.delete(id);
    clear.call(window, id);
  };
  window.__lcTimers = () => due.size > 0;
}

// In the page: the stylesheets it is still waiting for. One that failed to
// load has a `sheet` too, so it is not among them.
function pendingStyles() {
  return [...document.querySelectorAll('link[rel~="stylesheet" i]')]
    .filter((l) => l.href && !l.sheet && !l.disabled && !l.relList.contains("alternate") && (!l.type || l.type === "text/css") && (!l.media || matchMedia(l.media).matches))
    .map((l) => l.href);
}

// In the page, before its own scripts: a link or a script that would open a
// new tab opens in this one, which is the one recorded. A window.open that
// asks for a size is a window of its own, such as a sign-in, and stays one.
function sameTab() {
  const here = window === window.top ? "_self" : "_top";
  const isFrame = (name) => !!document.querySelector(`iframe[name="${CSS.escape(name)}"], frame[name="${CSS.escape(name)}"]`);
  const opensTab = (name) => !!name && !/^_(self|parent|top)$/i.test(name) && !isFrame(name);
  window.addEventListener("click", (e) => {
    const link = e.composedPath().find((n) => n.matches?.("a[href], area[href]"));
    if (!link || link.hasAttribute("download")) return;
    if (opensTab(link.target || document.querySelector("base[target]")?.target)) link.target = here;
  }, true);
  const open = window.open;
  window.open = function (url, name, features) {
    const sized = /\b(popup|width|height|innerwidth|innerheight)\b/i.test(features || "");
    return sized || !opensTab(name || "_blank") ? open.apply(window, arguments) : open.call(window, url ?? "", here);
  };
}

// When a quick take calls the page still: nothing drawn for `calmMs`, nothing
// `busy` and no request younger than `requestMs` under way. A page that
// always moves (a spinner, a caret, a video) counts as still after
// `ambientMs`, and only timers due within `timerMs` are waited for.
const STILL = { calmMs: 120, ambientMs: 1200, requestMs: 5000, timerMs: 1500 };
const LONG_LIVED = ["eventsource", "websocket", "media", "ping"];

const CHECK_ANIMATION_RATE = 8;

class WebStage extends Stage {
  // How long a page's stylesheets may hold up a step.
  stylesMs = 5000;

  constructor(page, opts) {
    super(opts);
    this.page = page;
    this.pointer = { x: opts.origin.w * 0.56, y: opts.origin.h * 0.52 };
    this.cheapLookups = true;
    this.noCursor = opts.noCursor;
    this.finger = opts.finger;
    this.hand = opts.finger || page.mouse;
    this.pageChecks = opts.pageChecks;
    this.cardsSeen = 0;
    this.dir = opts.dir;
    this.requests = new Map();
    this.whenStill = [];
    this.lateStyles = new Set();
  }

  // An idea page built on the kit reports what it would flag on screen
  // (idea/stage.js lint), a warning or a note; every page gets the pointer
  // check. A line that showed a card had the page covered, so the page need
  // not have changed during it.
  async endLine() {
    if (this.pageChecks) {
      const state = { line: this.line?.id || null, covered: this.covered || this.cards.length !== this.cardsSeen };
      this.cardsSeen = this.cards.length;
      for (const issue of await this.page.evaluate((o) => window.stage?.lint?.(o) || [], state)) {
        if (typeof issue === "string") this.warn("page", issue);
        else this.note("page", issue.note);
      }
    }
    await this.checkPointer();
  }

  // A pointer left on a small control hides it, and a line that names the
  // control is about it, so the take says so.
  async checkPointer() {
    if (this.noCursor || this.finger || this.covered || !this.line?.text) return;
    const hit = await this.page.evaluate(controlAt, this.pointer).catch(() => null);
    if (!coversNamed(hit, this.line.text)) return;
    this.warn("pointer", `the pointer rests on "${hit.name}" as the line ends, and the line names it, so the pointer hides what it is about; move it beside, as in s.moveTo(sel, { at: [0.5, 1.6] })`);
  }

  async drawOverlay() {
    if (await this.page.evaluate(() => !!window.__lc)) return;
    await this.page.addStyleTag({ content: OVERLAY_CSS });
    await this.page.evaluate(installStage, this.finger ? FINGER.stage : { cursorSvg: CURSOR_SVG, hotspot: HOTSPOT, scale: this.origin.scale });
    if (this.finger) {
      await this.page.addStyleTag({ content: FINGER.css });
      await this.page.evaluate(installFinger);
    }
    await this.page.evaluate(({ x, y }) => window.__lc.place(x, y), this.pointer);
    if (this.noCursor) await this.page.addStyleTag({ content: "#explaincast-cursor, #explaincast-ring { display: none !important; }" });
  }

  // The drawn cursor lives in the page, so a new page gets it again where the
  // stage last had it.
  async install() {
    await this.drawOverlay();
    await this.hand.move(this.pointer.x, this.pointer.y);
    this.page.on("domcontentloaded", () => this.drawOverlay().catch((e) => this.log(`overlay: ${e.message}`)));
    this.page.on("popup", (p) => this.note("window", `a second window opened at ${p.url()} and is not in the recording, which stays on the page that opened it`));
    if (this.quick) this.watchRequests();
    else if (this.fast) await this.quicken();
  }

  // A check plays the page's animations and transitions faster, so waiting
  // for the page to be still takes a fraction of the take's time.
  async quicken() {
    const cdp = await this.page.context().newCDPSession(this.page);
    const apply = () => cdp.send("Animation.setPlaybackRate", { playbackRate: CHECK_ANIMATION_RATE }).catch(() => {});
    await cdp.send("Animation.enable").catch(() => {});
    await apply();
    this.page.on("domcontentloaded", apply);
  }

  // A check's wait: until the page is still, at most `ms`, so the next step
  // finds it as the take would.
  async quiet(ms) {
    if (this.quick) return this.still(ms);
    const end = Date.now() + ms;
    await sleep(Math.min(ms, 60));
    while (Date.now() < end && (await this.page.evaluate(busy).catch(() => false))) await sleep(Math.min(50, end - Date.now()));
  }

  // A quick take's wait: everything the page does by itself plays out at its
  // own pace on camera, and only the rest of `ms`, in which nothing happens,
  // is jumped. A zoom that has not landed yet is aimed before the jump.
  async still(ms) {
    const start = Date.now();
    const end = start + ms;
    await sleep(Math.min(ms, STILL.calmMs));
    while (Date.now() < end) {
      const at = Date.now();
      if (!this.loading(at) && !(await this.page.evaluate(busy).catch(() => false)) && (at - this.capture.changedAt >= STILL.calmMs || at - start >= STILL.ambientMs)) break;
      await sleep(Math.max(0, Math.min(30, end - Date.now())));
    }
    for (const done of this.whenStill.splice(0)) done();
    await this.settle();
  }

  landed(ms) {
    return this.quick ? Promise.race([sleep(ms), new Promise((r) => this.whenStill.push(r))]) : super.landed(ms);
  }

  watchRequests() {
    const over = (r) => this.requests.delete(r);
    this.page.on("request", (r) => LONG_LIVED.includes(r.resourceType()) || this.requests.set(r, Date.now()));
    this.page.on("requestfinished", over);
    this.page.on("requestfailed", over);
  }

  loading(at) {
    return [...this.requests.values()].some((from) => at - from < STILL.requestMs);
  }

  async nudge(n) {
    await this.page.evaluate((n) => (document.getElementById("explaincast-tick").style.background = n % 2 ? "#000" : "#fff"), n);
  }

  async stylesLeft() {
    const urls = await this.page.evaluate(pendingStyles).catch(() => []);
    return urls.filter((u) => !this.lateStyles.has(u));
  }

  // Until the page has its styles, for at most `stylesMs`: before that
  // its layout is not the one the viewer gets. Images are not waited for.
  async styled() {
    let left = await this.stylesLeft();
    if (!left.length) return;
    const start = Date.now();
    const counted = this.waitFrom != null;
    if (!counted) this.waiting(start);
    while (left.length && Date.now() - start < this.stylesMs) {
      await sleep(40);
      left = await this.stylesLeft();
    }
    if (!counted) this.credit(Date.now() - start);
    this.log(`waited ${((Date.now() - start) / 1000).toFixed(1)} s for the page's styles`);
    for (const url of left) {
      this.lateStyles.add(url);
      this.note("styles", `${url} had not loaded after ${this.stylesMs / 1000} s, so the take went on without it; if the page looks wrong, answer that address in video.json "mock"`);
    }
  }

  // Looked for again when a new page's styles came in between.
  async locate(sel) {
    for (;;) {
      await this.styled();
      const el = this.page.locator(sel).first();
      if (!(await el.isVisible().catch(() => false))) return null;
      const b = await el.boundingBox().catch(() => null);
      if (!(await this.stylesLeft()).length) return b && { x: b.x, y: b.y, w: b.width, h: b.height };
    }
  }

  inView(r) {
    const c = { x: r.x + r.w / 2, y: r.y + r.h / 2 };
    return c.x >= 0 && c.y >= 0 && c.x <= this.origin.w && c.y <= this.origin.h;
  }

  async rectOf(sel) {
    const r = await this.waitFor(sel);
    if (this.inView(r)) return r;
    await this.scrollTo(sel);
    return this.waitFor(sel);
  }

  // On camera, centred, and done once the target has stopped moving.
  async scrollTo(sel) {
    await this.page.locator(sel).first().evaluate((el) => el.scrollIntoView({ behavior: "smooth", block: "center" }));
    let was = null;
    const end = Date.now() + 3000;
    while (Date.now() < end) {
      await sleep(120);
      const now = JSON.stringify(await this.locate(sel));
      if (now === was) return;
      was = now;
    }
    this.log(`${label(sel)} was still moving after the scroll`);
  }

  async glide(x, y, ms) {
    this.notePointer(x, y, ms);
    await this.showFinger(ms + 800);
    await this.page.evaluate(([x, y, ms]) => window.__lc?.moveTo(x, y, ms), [x, y, ms]).catch(() => {});
    this.pointer = { x, y };
    await this.hand.move(x, y);
  }

  async pressAt(p) {
    if (this.finger) await this.watchTop();
    await this.showFinger(450);
    await this.page.evaluate(() => window.__lc?.tap());
    await this.hand.down();
    await sleep(90);
    await this.hand.up();
    this.pointer = p;
  }

  async pressDown(p) {
    await this.showFinger(1200);
    await this.page.evaluate(() => window.__lc?.tap());
    await this.hand.down();
    this.pointer = p;
  }

  // A tap that opens another screen on a phone sends the vertical cut, which
  // follows the finger down the page, back to the top, where a screen starts.
  async watchTop() {
    const was = await this.page.evaluate(topOfPage).catch(() => null);
    this.pending.push(
      this.landed(500).then(async () => {
        const now = await this.page.evaluate(topOfPage).catch(() => null);
        if (this.t0 && now != null && now !== was) this.moves.push({ startMs: this.now() - this.t0, ms: 500, home: true });
      }),
    );
  }

  // A phone's finger is drawn for `ms`, then lifted out of the way.
  async showFinger(ms) {
    if (this.finger) await this.page.evaluate((ms) => window.__lcFinger?.(ms), ms).catch(() => {});
  }

  // A phone has no keys to show, so it gets a badge only when one is asked for.
  notePress(combo, opts) {
    return super.notePress(combo, this.finger ? { badge: false, ...opts } : opts);
  }

  // The real mouse moves in steps with the drawn pointer, so whatever the page
  // drags along stays under it.
  async dragGlide(x, y, ms) {
    this.notePointer(x, y, ms);
    await this.showFinger(ms + 400);
    const from = this.pointer;
    const start = Date.now();
    for (let t = 0; t < 1; await sleep(16)) {
      t = Math.min(1, (Date.now() - start) / ms);
      const s = jerk(t);
      const p = [from.x + (x - from.x) * s, from.y + (y - from.y) * s];
      await this.hand.move(p[0], p[1]);
      await this.page.evaluate(([px, py]) => window.__lc?.place(px, py), p).catch(() => {});
    }
    this.pointer = { x, y };
  }

  async release(p) {
    await this.hand.up();
    this.pointer = p;
  }

  // Clicks the control that opens the file picker and picks `files` (paths
  // from the video folder) in it. A headless take never draws the picker, so
  // the file is simply there after the click. `verify` waits for what the page
  // shows once it has the file.
  async upload(sel, files, opts = {}) {
    const list = [].concat(files).map((f) => path.resolve(this.dir || ".", f));
    for (const f of list) if (!fs.existsSync(f)) throw new Error(`upload: ${f} is not there (a relative path starts at the video folder)`);
    const chooser = this.page.waitForEvent("filechooser", { timeout: opts.timeout ?? 5000 });
    chooser.catch(() => {});
    await this.click(sel, { ...opts, verify: undefined });
    let picker;
    try {
      picker = await chooser;
    } catch {
      throw new Error(`upload: clicking ${label(sel)} opened no file picker; aim it at the button or drop zone that opens one`);
    }
    await picker.setFiles(list);
    this.log(`upload ${list.map((f) => path.basename(f)).join(", ")}`);
    if (typeof opts.verify === "function") await this.until(opts.verify, { timeout: opts.verifyMs ?? 8000, label: "the upload" });
    else if (opts.verify) await this.waitFor(opts.verify, opts.verifyMs ?? 8000);
  }

  typeText(text) {
    return this.page.keyboard.type(text);
  }

  sendKey(key) {
    return this.page.keyboard.press(key);
  }

  sendKeys(combo) {
    return this.page.keyboard.press(combo.split("+").map((k) => KEY_NAMES[k.toLowerCase()] || (k.length === 1 ? k.toUpperCase() : k)).join("+"));
  }

  hideCursor() {
    return this.page.evaluate(() => window.__lc?.hideCursor());
  }

  showCursor() {
    return this.page.evaluate(() => window.__lc?.showCursor());
  }
}

// The window's size includes the browser's own chrome; the page's has to be
// exactly the frame.
async function fitWindow(context, page, frame) {
  const cdp = await context.newCDPSession(page);
  const { windowId, bounds } = await cdp.send("Browser.getWindowForTarget");
  const inner = () => page.evaluate(() => [window.innerWidth, window.innerHeight]);
  const [w, h] = await inner();
  await cdp.send("Browser.setWindowBounds", { windowId, bounds: { width: bounds.width + frame.width - w, height: bounds.height + frame.height - h } });
  const end = Date.now() + 2000;
  for (;;) {
    const now = await inner();
    if (now[0] === frame.width && now[1] === frame.height) break;
    if (Date.now() >= end) throw new Error(`the page stayed ${now.join("x")}, not ${frame.width}x${frame.height}`);
    await sleep(50);
  }
  await cdp.detach();
}

async function openWeb({ video, dir, frame, log, quick = false }) {
  const t = video.target;
  const { phone } = frame;
  const density = Math.max(qualityOf(video).density, phone?.density ?? 0);
  const view = { width: frame.width, height: frame.height - frame.bar };
  const size = { width: view.width * density, height: view.height * density };
  // Only a browser-wide scale reaches the screencast in device pixels; a
  // context's deviceScaleFactor leaves its frames at half the size.
  const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: [`--force-device-scale-factor=${density}`, `--window-size=${frame.width},${frame.height + 100}`] });
  const context = await browser.newContext({
    viewport: null,
    // A strict CSP would refuse the drawn cursor's styles.
    bypassCSP: true,
    colorScheme: t.colorScheme || "light",
    ...(phone && { hasTouch: true, userAgent: phone.userAgent }),
  });
  // The same page in every take (fixtures.js): its time starts at "clock" and
  // runs on, timers and animations at their real pace, and "mock" answers its
  // requests with saved data.
  if (t.clock != null) {
    await context.clock.install({ time: t.clock });
    log(`clock: the page's time starts at ${t.clock}`);
  }
  const routes = mockRoutes(t.mock, dir);
  for (const [glob, reply] of routes) await context.route(glob, (route) => route.fulfill(reply));
  if (routes.length) log(`mock: ${routes.length} URL pattern(s) answered from video.json`);
  await context.addInitScript(sameTab);
  if (quick) await context.addInitScript(watchTimers, STILL.timerMs);
  const page = await context.newPage();
  const touch = phone ? await emulate(page, phone, density) : null;
  if (!phone) await fitWindow(context, page, frame);
  const bar = phone && barGraph(await drawBar(browser, path.join(path.dirname(dir), "_frame"), phone, density), phone, density);
  const url = t.file ? pathToFileURL(path.resolve(dir, t.file)).href : t.url;
  try {
    await page.goto(url, { waitUntil: "load" });
  } catch (e) {
    await browser.close();
    throw new Error(`could not open ${url}: ${e.message.split("\n")[0]}`);
  }
  log(`opened ${url}`);
  const origin = { x: 0, y: 0, w: view.width, h: view.height, scale: ZOOM };
  return {
    hooks: { page, context },
    density,
    bar,
    // A page on the idea kit lays itself out first and says so with window.ready.
    ready: async () => {
      if (!t.file) return;
      await page.waitForFunction(() => !window.stage || window.ready === true, null, { timeout: 15000 }).catch(() => {
        throw new Error(`${t.file} loads the idea kit but never set window.ready; check that it calls stage.steps()`);
      });
    },
    capture: (onFrame) => new Screencast(page, size, onFrame).start(),
    stage: (opts) => new WebStage(page, { ...opts, origin, noCursor: t.cursor === false, pageChecks: !!t.file, finger: touch && finger(touch) }),
    close: () => browser.close(),
  };
}

module.exports = { openWeb, WebStage, watchTimers };
