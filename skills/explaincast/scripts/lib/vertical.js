// The 9:16 cut for Shorts, Reels and TikTok (video.json "vertical": true),
// made beside the landscape MP4 from the same take and soundtrack. The title
// sits at the top under the brand or the chapter it is in; under it a square
// of the window follows the pointer and pushes in where the take zooms; under
// that the narration runs as big captions with the spoken word lit. Cards fill
// the screen as they do in the landscape cut. Everything that matters stays
// clear of the bands the apps cover with their own buttons and text. A phone's
// screen (phone.js) is the shape of the picture, so it fills it instead, with
// no title over it, and slides up and down with the finger.
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");
const { ffmpeg } = require("./ffmpeg");
const { move } = require("./files");
const { track, toFrames } = require("./keyframes");
const { FPS, MASTER_OUT, MASTER_TAGS } = require("./compose");
const { CARD_FADE_MS, OPEN_LIFT, POOLS_AT_REST } = require("./overlay");
const { buildCues } = require("./captions");
const { chapterMarks } = require("./chapters");
const { encodeArgs } = require("./quality");

const SIZE = { width: 1080, height: 1920 };
const WIN = { x: 48, y: 470, size: 984, radius: 44 };
const EYEBROW = { x: 64, y: 150, h: 72 };
const TITLE = { top: 236, bottom: 440, font: 104 };
const CAPTION = { mid: 1550, h: 200, font: 64, chars: 20 };
const KEYS = { scale: 0.75, mid: WIN.y + WIN.size - 90 };
const SANS = `-apple-system, "SF Pro Display", "Helvetica Neue", "Segoe UI", Arial, sans-serif`;
const LIT = "#ffd84d";
// The crop moves once the pointer is this share of the square's side from its
// middle, and not for less than `minPx` of the normal picture; a move lasts the glide
// plus `extraMs`, `minMs` at least.
const FOLLOW = { band: 0.3, minPx: 120, extraMs: 150, minMs: 600 };
// Between the apps' own band at the top, where the phone's status bar goes, and
// the captions: what the finger works on is kept there, about its middle, and
// the end of the page can slide up to where it ends.
const CLEAR = { mid: 800, bottom: 1450 };

const HOLD = "loop=loop=-1:size=1";

const sec = (ms) => (ms / 1000).toFixed(3);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// Pure: the part of the take (`cap`, its size) the picture shows at a time, in
// the take's pixels: `w` by `h`, what it looks at `eye` of the way down it.
// `below` is how far past the take's end it may slide and `reach` how far the
// pointer strays before it follows. A phone's screen is this large already, so
// a zoom there only slides to its target (`zooms`).
function squareView(cap) {
  const side = Math.min(cap.w, cap.h);
  return { w: side, h: side, eye: 0.5, below: 0, reach: { x: side * FOLLOW.band, y: side * FOLLOW.band }, zooms: true, from: { x: cap.w / 2, y: cap.h / 2 } };
}
function phoneView(cap) {
  const px = cap.w / SIZE.width;
  const h = 2 * Math.round((SIZE.height * px) / 2);
  return { w: cap.w, h, eye: CLEAR.mid / SIZE.height, below: 2 * Math.round(((SIZE.height - CLEAR.bottom) * px) / 2), reach: { x: Infinity, y: h * FOLLOW.band }, zooms: false, from: { x: cap.w / 2, y: 0 } };
}

// Pure: where the picture looks over time, as keys ({ startMs, ms, cx, cy,
// scale }) in the take's pixels. `moves` (the pointer's glides) and `zooms`
// are in the landscape picture's pixels at no zoom, `box` is where the take
// sits in that picture and `cap` is the take's size. The view follows the
// pointer once it strays from the middle; a zoom holds it on its target at
// the zoom's scale, and a zoom out hands it back to the pointer.
function cameraKeys({ moves = [], zooms = [], cap, box, view = squareView(cap) }) {
  const minPx = (FOLLOW.minPx * cap.w) / box.w;
  const toCap = (x, y) => ({ x: ((x - box.x) * cap.w) / box.w, y: ((y - box.y) * cap.h) / box.h });
  const above = view.h * view.eye;
  const inside = (p) => ({ cx: clamp(p.x, view.w / 2, cap.w - view.w / 2), cy: clamp(p.y, above, cap.h + view.below - view.h + above) });
  const events = [...moves.map((m) => ({ kind: "move", ...m })), ...zooms.map((z) => ({ kind: "zoom", ...z }))].sort((a, b) => a.startMs - b.startMs);
  const keys = [];
  const start = inside(view.from);
  let at = start;
  let pointer = null;
  let zoomed = false;
  for (const e of events) {
    if (e.kind === "zoom") {
      zoomed = e.scale > 1;
      const c = zoomed ? toCap(e.cx, e.cy) : null;
      at = zoomed ? { cx: c.x, cy: c.y } : inside(pointer || { x: at.cx, y: at.cy });
      keys.push({ startMs: e.startMs, ms: e.ms, ...at, scale: zoomed && view.zooms ? e.scale : 1 });
      continue;
    }
    if (e.home) {
      if (!zoomed && at.cy !== start.cy) keys.push({ startMs: e.startMs, ms: Math.max(FOLLOW.minMs, e.ms), ...(at = start), scale: 1 });
      continue;
    }
    pointer = toCap(e.x, e.y);
    if (zoomed) continue;
    if (Math.abs(pointer.x - at.cx) <= view.reach.x && Math.abs(pointer.y - at.cy) <= view.reach.y) continue;
    const next = inside(pointer);
    if (Math.abs(next.cx - at.cx) < minPx && Math.abs(next.cy - at.cy) < minPx) continue;
    at = next;
    keys.push({ startMs: e.startMs, ms: Math.max(FOLLOW.minMs, e.ms + FOLLOW.extraMs), ...at, scale: 1 });
  }
  return { view, start, keys };
}

// The take as the view shows it: cropped to a part that eases along with the
// keys, and pushed in with zoompan wherever a key zooms. `mask` is the input
// with the shape of a phone's screen, which moves with it.
function cameraFilter({ view, start, keys, cap, captureIn, mask = null }) {
  const f = toFrames(keys, FPS);
  const above = view.h * view.eye;
  const along = (n) => ({ cx: track(f, start.cx, (k) => k.cx, n), cy: track(f, start.cy, (k) => k.cy, n) });
  const corner = ({ cx, cy }) => ({ x: `clip(${cx}-${view.w / 2},0,${cap.w - view.w})`, y: `clip(${cy}-${above},0,${cap.h + view.below - view.h})` });
  const c = corner(along("n"));
  const crop = `crop=${view.w}:${view.h}:'${c.x}':'${c.y}'`;
  if (mask) return `fps=${FPS},scale=${cap.w}:${cap.h}:${captureIn},format=rgba[screen];[${mask}:v]format=gray,${HOLD}[shape];[screen][shape]alphamerge,pad=${cap.w}:${cap.h + view.below}:0:0:color=black@0,${crop},scale=${SIZE.width}:${SIZE.height}`;
  if (!keys.some((k) => k.scale > 1)) return `fps=${FPS},${crop},scale=${WIN.size}:${WIN.size}:${captureIn},format=rgba`;
  const a = along("in");
  const o = corner(a);
  const z = track(f, 1, (k) => k.scale, "in");
  const x = `clip((${a.cx})-(${o.x})-iw/zoom/2,0,iw-iw/zoom)`;
  const y = `clip((${a.cy})-(${o.y})-ih/zoom/2,0,ih-ih/zoom)`;
  return `fps=${FPS},${crop},scale=${view.w}:${view.h}:${captureIn},format=rgba,zoompan=z='${z}':x='${x}':y='${y}':d=1:s=${WIN.size}x${WIN.size}:fps=${FPS}`;
}

// Pure: what the line above the title says over time ({ startMs, ms, text,
// n }): the brand until the first chapter, then each chapter, numbered, once
// the video has two or more. `list` is the chapters to name ({ ms, name }).
function eyebrows({ list, brand, endMs }) {
  const marks = list.length >= 2 ? list.map((c, i) => ({ startMs: c.ms, text: c.name, n: i + 1 })) : [];
  if (brand && (!marks.length || marks[0].startMs > 0)) marks.unshift({ startMs: 0, text: brand, n: null });
  return marks.map((m, i) => ({ ...m, ms: (i + 1 < marks.length ? marks[i + 1].startMs : endMs) - m.startMs })).filter((m) => m.ms > 0);
}

// Pure: short phrases of a cue's words, one caption line each, broken after
// punctuation or before `max` characters.
function phrases(words, max = CAPTION.chars) {
  const out = [];
  let cur = [];
  for (const w of words) {
    const text = [...cur, w].map((x) => x.text).join(" ");
    if (cur.length && (text.length > max || /[.!?,;:]["')]?$/.test(cur.at(-1).text))) {
      out.push(cur);
      cur = [];
    }
    cur.push(w);
  }
  if (cur.length) out.push(cur);
  return out;
}

// Pure: a picture for every spoken word ({ startMs, ms, words, lit }), the
// phrase it is in with that word lit, from the landscape captions' cues.
function captionShots(cues, max = CAPTION.chars) {
  const shots = [];
  for (const cue of cues) {
    const groups = phrases(cue.words, max);
    groups.forEach((g, gi) => {
      const end = gi + 1 < groups.length ? groups[gi + 1][0].ms : cue.endMs;
      g.forEach((w, wi) => {
        const until = wi + 1 < g.length ? g[wi + 1].ms : end;
        if (until > w.ms) shots.push({ startMs: w.ms, ms: until - w.ms, words: g.map((x) => x.text), lit: wi });
      });
    });
  }
  return shots;
}

const doc = (body, css, w, h) =>
  `<!doctype html><meta charset="utf-8"><style>html,body{margin:0;background:transparent;width:${w}px;height:${h}px;overflow:hidden}*{box-sizing:border-box}${css}</style>${body}`;

// Every drawing ({ html, w, h }) as a PNG in `dir`, named by what it shows.
// A page that defines window.fit() gets it called once its fonts are in.
async function drawStills(dir, items) {
  fs.mkdirSync(dir, { recursive: true });
  const files = items.map((it) => path.join(dir, `${crypto.createHash("sha1").update(`${it.w}x${it.h}:${it.html}`).digest("hex").slice(0, 12)}.png`));
  const todo = items.map((it, i) => [files[i], it]).filter(([file]) => !fs.existsSync(file));
  if (!todo.length) return files;
  const { chromium, CHROME } = require("./browser");
  const browser = await chromium.launch({ executablePath: CHROME, headless: true });
  try {
    const pages = new Map();
    for (const [file, it] of todo) {
      const size = `${it.w}x${it.h}`;
      if (!pages.has(size)) pages.set(size, await browser.newPage({ viewport: { width: it.w, height: it.h }, deviceScaleFactor: 1 }));
      const page = pages.get(size);
      await page.setContent(it.html);
      await page.evaluate(() =>
        document.fonts.ready.then(() => {
          const fit = window.fit;
          window.fit = undefined;
          fit?.();
        }),
      );
      await page.screenshot({ path: file, omitBackground: true });
    }
  } finally {
    await browser.close();
  }
  return files;
}

// The canvas with the title and the window's shadow, and the window's mask. A
// phone's screen fills the canvas, so it has neither, and its mask is the
// screen's own (`cap`), rounded at its end.
function backdrop({ title, look, phone, cap }) {
  const pools = look.pools ? `<div id="pools"></div>` : "";
  const fit = `<script>window.fit=()=>{const h=document.querySelector("h1");let s=${TITLE.font};const lines=()=>Math.round(h.getBoundingClientRect().height/(s*1.02));while(s>44&&(h.getBoundingClientRect().bottom>${TITLE.bottom}||lines()>3||h.scrollWidth>h.clientWidth+1)){s-=4;h.style.fontSize=s+"px"}}</script>`;
  const canvas = `body{background:${look.canvas}}
     #pools{position:absolute;inset:-20%;filter:blur(60px);background:${look.pools};transform:${POOLS_AT_REST};opacity:.6}`;
  if (phone) {
    const round = (phone.radius * cap.w) / phone.width;
    return [
      { html: doc(pools, canvas, SIZE.width, SIZE.height), w: SIZE.width, h: SIZE.height },
      { html: doc("<div></div>", `body{background:#000}div{position:absolute;inset:0;border-radius:0 0 ${round}px ${round}px;background:#fff}`, cap.w, cap.h), w: cap.w, h: cap.h },
    ];
  }
  const bg = doc(
    `${pools}<h1>${esc(title)}</h1><div class="win"></div>${fit}`,
    `${look.fontFace}${canvas}
     h1{position:absolute;left:64px;right:64px;top:${TITLE.top}px;margin:0;color:${look.ink};font:600 ${TITLE.font}px/1.02 ${look.font};letter-spacing:-0.02em;text-wrap:balance}
     .win{position:absolute;left:${WIN.x}px;top:${WIN.y}px;width:${WIN.size}px;height:${WIN.size}px;border-radius:${WIN.radius}px;box-shadow:0 0 0 2px rgba(0,0,0,.10),0 48px 100px -36px rgba(0,0,0,.5),0 12px 30px -12px rgba(0,0,0,.25)}`,
    SIZE.width,
    SIZE.height,
  );
  const mask = doc(`<div></div>`, `body{background:#000}div{position:absolute;inset:0;border-radius:${WIN.radius}px;background:#fff}`, WIN.size, WIN.size);
  return [
    { html: bg, w: SIZE.width, h: SIZE.height },
    { html: mask, w: WIN.size, h: WIN.size },
  ];
}

function eyebrowHtml(m, look) {
  const pill = m.n == null ? "" : `<b>${String(m.n).padStart(2, "0")}</b>`;
  return {
    html: doc(
      `<div class="e">${pill}<span>${esc(m.text)}</span></div>`,
      `.e{position:absolute;left:0;top:0;bottom:0;right:0;display:flex;align-items:center;gap:18px;color:${look.ink};font:650 40px/1 ${SANS}}
       .e span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
       .e b{flex:none;display:grid;place-items:center;width:60px;height:60px;border-radius:18px;background:${look.ink};color:${look.canvas};font:800 27px/1 ${SANS}}
       ${m.n == null ? ".e{font:650 34px/1 " + SANS + ";letter-spacing:.16em;text-transform:uppercase;opacity:.62}" : ""}`,
      SIZE.width - 2 * EYEBROW.x,
      EYEBROW.h,
    ),
    w: SIZE.width - 2 * EYEBROW.x,
    h: EYEBROW.h,
  };
}

function captionHtml(shot) {
  const words = shot.words.map((w, k) => `<span class="${k === shot.lit ? "on" : k < shot.lit ? "said" : ""}">${esc(w)}</span>`).join(" ");
  return {
    html: doc(
      `<div class="c">${words}</div>`,
      `.c{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);max-width:${SIZE.width - 60}px;white-space:nowrap;padding:.16em .34em;border-radius:.42em;background:rgba(16,16,20,.82);color:rgba(255,255,255,.62);font:750 ${CAPTION.font}px/1.15 ${SANS};letter-spacing:-0.012em;box-shadow:0 10px 30px rgba(0,0,0,.25)}
       .c span{display:inline-block;padding:0 .07em;margin:0 -.07em;border-radius:.16em}
       .c span.said{color:#fff}.c span.on{background:${LIT};color:#141414}`,
      SIZE.width,
      CAPTION.h,
    ),
    w: SIZE.width,
    h: CAPTION.h,
  };
}

// The captions as one input: an ffconcat of their pictures, each for its
// time, with `blank` before, between and after them.
function captionList(file, shots, blank) {
  const rows = ["ffconcat version 1.0"];
  let at = 0;
  for (const s of shots) {
    const start = Math.max(s.startMs, at);
    if (start > at) rows.push(`file '${blank}'`, `duration ${sec(start - at)}`);
    rows.push(`file '${s.file}'`, `duration ${sec(s.ms)}`);
    at = start + s.ms;
  }
  // The last picture's duration only counts with another file after it.
  rows.push(`file '${blank}'`, "duration 1", `file '${blank}'`);
  fs.writeFileSync(file, `${rows.join("\n")}\n`);
}

// The cards as vertical clips, drawn again only when the cards or their look
// change.
async function verticalCards(cards, dir, look, atOnce) {
  if (!cards.length) return [];
  const { renderCards, cardLook } = require("./cards");
  const key = crypto.createHash("sha1").update(JSON.stringify([cardLook(look), SIZE, cards.map((c) => [c.title, c.startMs, c.ms, c.first, c.hold])])).digest("hex").slice(0, 12);
  const stamp = path.join(dir, "key.txt");
  const files = cards.map((_, i) => path.join(dir, `card-${String(i).padStart(2, "0")}.mkv`));
  if (fs.existsSync(stamp) && fs.readFileSync(stamp, "utf8") === key && files.every((f) => fs.existsSync(f))) return files;
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const made = await renderCards(cards, dir, SIZE, { layout: "vertical", look, atOnce });
  fs.writeFileSync(stamp, key);
  return made;
}

function probe(file, entries) {
  return execFileSync("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", entries, "-of", "csv=p=0", file], { encoding: "utf8" }).trim();
}

// Renders `file` from the take (`take`, its `timeline`, in take time). `box`
// is where the take sits in the landscape picture, `zooms` its zooms as the
// landscape cut plays them, `keys` and `keyFiles` its key badges. Without an
// edit the sound is the landscape MP4's (`audioFrom`); with one (`plan`, see
// edit.js) the picture is cut the same way and `mix` mixes the sound again.
// `quality` (quality.js) sets the encode, and `onProgress` is told how far that
// is, from 0 to 1.
// Returns { file, ms }.
async function renderVertical({ dir, file, take, timeline, lines, video, look, box, phone = null, captureIn, zooms = [], keys = [], keyFiles = [], plan = null, mix, audioFrom, badgeDir, quality, onProgress = () => {}, log = console.log }) {
  const work = path.join(dir, ".vertical");
  fs.rmSync(work, { recursive: true, force: true });
  fs.mkdirSync(work, { recursive: true });
  const part = `${file}.part`;
  try {
    const totalMs = timeline.totalMs;
    const [capW, capH] = probe(take, "stream=width,height").split(",").map(Number);
    const cap = { w: capW, h: capH };
    if (!timeline.moves) log("vertical: this take has no pointer path (it was recorded before the vertical cut could follow one), so the picture stays where it starts except on zooms; --fresh records one");
    const camera = cameraKeys({ moves: timeline.moves, zooms, cap, box, view: phone ? phoneView(cap) : squareView(cap) });

    const cards = timeline.cards || [];
    const opener = cards.find((c) => c.first && !c.hold);
    const outro = timeline.lines.at(-1);
    const silentEnd = outro && !(video.narration || []).find((n) => n.id === outro.id)?.text ? outro.startMs : totalMs;
    // The opening chapter that only the start makes ("Intro") goes unnamed.
    const list = chapterMarks(timeline, video).filter((c) => c.from !== "start" || video.narration?.[0]?.chapter);
    const marks = phone ? [] : eyebrows({ list, brand: video.brand, endMs: silentEnd });
    const shots = captionShots(buildCues(timeline, lines));

    const stills = path.join(work, "stills");
    const [bgFile, maskFile, blank, ...rest] = await drawStills(stills, [
      ...backdrop({ title: opener?.title || video.title, look, phone, cap }),
      { html: doc("", "", SIZE.width, CAPTION.h), w: SIZE.width, h: CAPTION.h },
      ...marks.map((m) => eyebrowHtml(m, look)),
      ...shots.map(captionHtml),
    ]);
    const markFiles = rest.slice(0, marks.length);
    shots.forEach((s, i) => (s.file = rest[marks.length + i]));
    const capList = path.join(work, "captions.ffconcat");
    captionList(capList, shots, blank);
    const cardFiles = await verticalCards(cards, path.join(dir, "cards-vertical"), look, quality.cardsAtOnce);

    const inputs = ["-i", take];
    const add = (...args) => {
      const idx = inputs.filter((a) => a === "-i").length;
      inputs.push(...args);
      return idx;
    };
    const bgIn = add("-framerate", String(FPS), "-i", bgFile);
    const maskIn = add("-framerate", String(FPS), "-i", maskFile);
    const capIn = add("-f", "concat", "-safe", "0", "-i", capList);
    const parts = [
      ...(phone
        ? [`[0:v]${cameraFilter({ ...camera, cap, captureIn, mask: maskIn })}[w]`]
        : [`[0:v]${cameraFilter({ ...camera, cap, captureIn })}[w0]`, `[${maskIn}:v]format=gray,${HOLD}[m]`, `[w0][m]alphamerge[w]`]),
      `[${bgIn}:v]format=rgba,${HOLD}[bg]`,
      `[bg][w]overlay=x=${phone ? 0 : WIN.x}:y=${phone ? 0 : WIN.y}:eof_action=repeat[v0]`,
    ];
    let last = "v0";
    // A still laid over the picture from `startMs` for `ms`, eased in and out.
    const still = (picture, { x, y, startMs, ms, scale = 1, fadeIn = 0.25, fadeOut = 0.25 }, label) => {
      const idx = add("-framerate", String(FPS), "-loop", "1", "-t", sec(ms), "-i", picture);
      const len = ms / 1000;
      const fades = [`fade=t=in:st=0:d=${fadeIn}:alpha=1`];
      if (len > fadeIn + fadeOut) fades.push(`fade=t=out:st=${(len - fadeOut).toFixed(3)}:d=${fadeOut}:alpha=1`);
      const size = scale === 1 ? "" : `scale=iw*${scale}:ih*${scale},`;
      parts.push(
        `[${idx}:v]${size}format=rgba,${fades.join(",")},setpts=PTS-STARTPTS+${sec(startMs)}/TB[${label}]`,
        `[${last}][${label}]overlay=x=${x}:y=${y}:eof_action=pass:enable='between(t,${sec(startMs)},${sec(startMs + ms)})'[${label}o]`,
      );
      last = `${label}o`;
    };
    marks.forEach((m, i) => still(markFiles[i], { x: EYEBROW.x, y: EYEBROW.y, startMs: m.startMs, ms: m.ms, fadeOut: 0.15 }, `e${i}`));
    keys.forEach((k, i) => still(keyFiles[i], { x: `${SIZE.width / 2}-overlay_w/2`, y: `${KEYS.mid}-overlay_h/2`, startMs: k.startMs, ms: k.ms, scale: KEYS.scale, fadeIn: 0.12, fadeOut: 0.2 }, `k${i}`));
    parts.push(`[${capIn}:v]fps=${FPS},format=rgba[cap]`, `[${last}][cap]overlay=x=0:y=${CAPTION.mid - CAPTION.h / 2}:eof_action=pass[vcap]`);
    last = "vcap";
    // Cards as the landscape cut lays them (compose.js): the opener covers the
    // start and fades out slower while its words lift away; a held card stays.
    const fade = CARD_FADE_MS / 1000;
    cards.forEach((card, i) => {
      const idx = add("-i", cardFiles[i]);
      const start = card.first ? 0 : card.startMs / 1000;
      const lifts = card === opener;
      const len = (card.first ? card.startMs + card.ms : card.ms) / 1000 + (lifts ? (OPEN_LIFT.fadeMs - OPEN_LIFT.leadMs) / 1000 : 0);
      const end = card.hold ? totalMs / 1000 + 1 : start + len;
      const fadeOut = lifts ? OPEN_LIFT.fadeMs / 1000 : fade;
      const fades = [];
      if (!card.first) fades.push(`fade=t=in:st=0:d=${fade}:alpha=1`);
      if (!card.hold) fades.push(`fade=t=out:st=${(len - fadeOut).toFixed(3)}:d=${fadeOut}:alpha=1`);
      parts.push(
        `[${idx}:v]${["format=rgba", ...fades, `setpts=PTS-STARTPTS+${start.toFixed(3)}/TB`].join(",")}[c${i}]`,
        `[${last}][c${i}]overlay=eof_action=${card.hold ? "repeat" : "pass"}:enable='between(t,${start.toFixed(3)},${end.toFixed(3)})'[vc${i}]`,
      );
      last = `vc${i}`;
    });
    parts.push(`[${last}]${MASTER_OUT}[vout]`);

    const encode = [...encodeArgs(quality, { master: !!plan }), "-pix_fmt", "yuv420p", "-r", String(FPS), ...MASTER_TAGS];
    if (plan) {
      // Nearly lossless, since the edit encodes it once more.
      const straight = path.join(work, "straight.mp4");
      await ffmpeg([...inputs, "-filter_complex", parts.join(";"), "-map", "[vout]", ...encode, "-an", "-t", sec(totalMs), "-f", "mp4", straight], { onTime: (ms) => onProgress((0.6 * ms) / totalMs) });
      const { renderEdit } = require("./edit");
      // A wait has nothing said, so its badge goes where the captions would be.
      const badgeAt = { x: 0.5, y: CAPTION.mid / SIZE.height, scale: KEYS.scale };
      await renderEdit({ src: straight, out: part, plan, timeline, clips: lines, mix, badgeDir, workDir: path.join(work, "edit"), size: SIZE, badgeAt, quality, onProgress: (done) => onProgress(0.6 + 0.4 * done), log: () => {} });
    } else {
      const audioIn = add("-i", audioFrom);
      await ffmpeg([...inputs, "-filter_complex", parts.join(";"), "-map", "[vout]", "-map", `${audioIn}:a`, ...encode, "-c:a", "copy", "-t", sec(totalMs), "-movflags", "+faststart", "-f", "mp4", part], { onTime: (ms) => onProgress(ms / totalMs) });
    }
    move(part, file);
    const ms = Math.round(Number(probe(file, "format=duration").split("\n")[0]) * 1000);
    return { file, ms };
  } finally {
    fs.rmSync(part, { force: true });
    fs.rmSync(work, { recursive: true, force: true });
  }
}

module.exports = { SIZE, WIN, cameraKeys, phoneView, eyebrows, phrases, captionShots, renderVertical };
