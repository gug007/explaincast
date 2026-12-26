// Renders each topic card as its own clip in headless Chromium, for compose.js
// to lay over the capture with alpha fades.
const crypto = require("crypto");
const path = require("path");
const { sleep } = require("./words");
const { overlayCss, CURSOR_SVG, HOTSPOT, OPEN_LIFT, installStage } = require("./overlay");
const { DEFAULT_LOOK } = require("./look");
const { Recorder } = require("./recorder");
const { chromium, CHROME } = require("./browser");

// The card page in a look's colours and face (look.js).
const cardHtml = (look) => `<!doctype html><html><head><meta charset="utf-8"><style>
html, body { margin: 0; background: ${look.canvas}; overflow: hidden; }
${look.fontFace}${overlayCss(look)}
</style></head><body></body></html>`;

// Changes whenever the card's look or its hand-over does, so a re-cut renders
// clips from an earlier look again instead of reusing them.
// Cards set their title in the left column, beside the window the mux stands
// at their right (compose.js COVER).
const APP_LAYOUT = "cover";

const cardLook = (look = DEFAULT_LOOK, scale = 1) =>
  crypto
    .createHash("sha1")
    .update(cardHtml(look) + installStage.toString() + JSON.stringify(OPEN_LIFT) + APP_LAYOUT + look.key + (scale === 1 ? "" : `@${scale}`))
    .digest("hex")
    .slice(0, 12);

// The page with the stage in it, ready for a card: the face loaded and the
// logo decoded first, so both are there on the card's first frame.
async function cardPage(page, look) {
  await page.setContent(cardHtml(look));
  await page.evaluate(installStage, { cursorSvg: CURSOR_SVG, hotspot: HOTSPOT, logo: look.logo });
  await page.evaluate((font) => Promise.all([document.fonts.load(`600 150px ${font}`).catch(() => {}), window.__lc.logoReady()]), look.font);
}

// One card on a page of its own, played and recorded in real time.
async function renderCard(page, card, file, size) {
  await page.evaluate(() => window.__lc.cover());
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  const rec = new Recorder(file);
  await page.screencast.start({ size, quality: 92, onFrame: (f) => rec.frame(f) });
  const startedAt = Date.now();
  for (let n = 0; !rec.started && Date.now() - startedAt < 5000; n++) {
    await page.evaluate((n) => (document.getElementById("explaincast-tick").style.background = n % 2 ? "#000" : "#fff"), n);
    await sleep(20);
  }
  if (!rec.started) throw new Error("card screencast never started");
  const t0 = rec.startWall;
  // An opener holds blank canvas until its beat ran, then the words animate
  // in over the opaque card; the fades are added at mux time. Held cards never
  // resolve, so that promise is dropped with the browser. The opener runs on
  // past its end while the mux fades it out, and its words lift away.
  const lead = card.first ? card.startMs : 0;
  const lifts = card.first && !card.hold;
  const length = lead + card.ms + (lifts ? OPEN_LIFT.fadeMs - OPEN_LIFT.leadMs : 0);
  if (lead > 0) await sleep(Math.max(0, t0 + lead - Date.now()));
  page.evaluate(({ t, ms, logo }) => window.__lc.card(t, ms, true, logo), { t: card.title, ms: card.ms + 2000, logo: !!card.hold }).catch(() => {});
  if (lifts) {
    await sleep(Math.max(0, t0 + lead + card.ms - OPEN_LIFT.titleLeadMs - Date.now()));
    await page.evaluate((ms) => window.__lc.lift(ms), OPEN_LIFT.titleMs);
  }
  const rest = t0 + length - Date.now();
  if (rest > 0) await sleep(rest);
  await page.screencast.stop();
  await rec.stop(length);
}

// The cards laid out on `size` and recorded at `scale` times it, `atOnce` of
// them side by side (quality.js). A held card (the closing one) carries the
// look's logo.
async function renderCards(cards, dir, size, { layout, look = DEFAULT_LOOK, scale = 1, atOnce = 1 } = {}) {
  if (!cards.length) return [];
  // A picture larger than its layout has to be painted at that density; a
  // smaller one the screencast scales down itself.
  const dense = Math.max(1, scale);
  const recorded = { width: Math.round(size.width * scale), height: Math.round(size.height * scale) };
  const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: dense === 1 ? [] : [`--force-device-scale-factor=${dense}`] });
  try {
    const context = await browser.newContext({ viewport: size, deviceScaleFactor: dense });
    const files = cards.map((_, i) => path.join(dir, `card-${String(i).padStart(2, "0")}.mkv`));
    const queue = cards.entries();
    const drawer = async () => {
      const page = await context.newPage();
      await cardPage(page, look);
      if (layout) await page.evaluate((cls) => document.getElementById("explaincast-card").classList.add(cls), layout);
      for (const [i, card] of queue) await renderCard(page, card, files[i], recorded);
    };
    await Promise.all(Array.from({ length: Math.min(atOnce, cards.length) }, drawer));
    return files;
  } finally {
    await browser.close();
  }
}

// The YouTube thumbnail: the opening card itself, drawn still once its words
// have settled, instead of a frame grabbed from the video (the words now lift
// away before the card ends, and a short opener leaves few clean frames).
async function renderThumbnail(title, file, size, look = DEFAULT_LOOK) {
  const { execFileSync } = require("child_process");
  const browser = await chromium.launch({ executablePath: CHROME, headless: true });
  try {
    const page = await browser.newPage({ viewport: size, deviceScaleFactor: 1 });
    await cardPage(page, look);
    await page.evaluate(() => window.__lc.cover());
    page.evaluate(({ t }) => window.__lc.card(t, 60000, true), { t: title }).catch(() => {});
    const words = title.split(/\s+/).length;
    await sleep(140 + (words - 1) * 110 + 640 + 600);
    const png = `${file}.png`;
    await page.screenshot({ path: png });
    execFileSync("ffmpeg", ["-v", "error", "-y", "-i", png, "-vf", "scale=1280:720", "-q:v", "2", file]);
    require("fs").rmSync(png, { force: true });
  } finally {
    await browser.close();
  }
}

module.exports = { renderCards, renderThumbnail, cardLook, APP_LAYOUT };
