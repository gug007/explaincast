// video.json target "device": "iphone". The page gets the phone's size, touch
// and browser name; the recording gets a status bar above the page, so every
// step after it sees one phone screen; and the finished picture draws the
// phone around that screen. Sizes are in the phone's own points.
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const PHONES = {
  iphone: {
    width: 390,
    height: 844,
    radius: 50,
    // The page starts under a status bar this tall.
    bar: 54,
    density: 3,
    // 640 of the picture's 720 points, which leaves room for the phone's edge.
    scale: 640 / 844,
    userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1",
  },
};
const NAMES = Object.keys(PHONES).join(", ");

const phoneOf = (target) => (Object.hasOwn(PHONES, target?.device ?? "") ? PHONES[target.device] : null);

// What is wrong with a target's "device", or null.
function deviceProblem(target) {
  if (target?.device == null) return null;
  if (!phoneOf(target)) return `the target's "device" is ${NAMES} (got ${JSON.stringify(target.device)})`;
  if (target.type !== "web") return 'only a web target takes a "device"';
  if (target.width || target.height) return 'the target\'s "device" sets its size, so leave out "width" and "height"';
  return null;
}

// The phone's edge around its screen (a box of `u` pixels to a point), as CSS:
// shadows for the frame and its side buttons.
const EDGE = 12;
const BUTTONS = [["left", 168, 30], ["left", 222, 58], ["left", 294, 58], ["right", 240, 94]];
function phoneShell(u) {
  const button = ([side, top, h]) => `<i style="position:absolute;${side}:${-(EDGE + 2.5) * u}px;top:${top * u}px;width:${4 * u}px;height:${h * u}px;border-radius:${1.5 * u}px;background:#3d3d42"></i>`;
  return {
    edge: `0 0 0 ${(EDGE - 2.5) * u}px #0b0b0d, 0 0 0 ${EDGE * u}px #4b4b51`,
    buttons: BUTTONS.map(button).join(""),
  };
}

const ICONS = `<svg width="78" height="14" viewBox="0 0 78 14" fill="#fff">
  <rect x="0" y="8.5" width="3" height="4" rx="1"/><rect x="4.9" y="6" width="3" height="6.5" rx="1"/><rect x="9.8" y="3.3" width="3" height="9.2" rx="1"/><rect x="14.7" y=".5" width="3" height="12" rx="1"/>
  <g fill="none" stroke="#fff" stroke-width="2.2"><path d="M24.6 5a10.4 10.4 0 0 1 14.8 0M27.3 8.1a6.6 6.6 0 0 1 9.4 0"/></g><path d="M32 12.9 29.5 10.4a3.5 3.5 0 0 1 5 0z"/>
  <rect x="46.5" y=".9" width="24" height="11.6" rx="3.6" fill="none" stroke="#fff" stroke-opacity=".45"/><rect x="48.3" y="2.7" width="20.4" height="8" rx="2.1"/><path d="M72.2 4.7v4c.8-.3 1.4-1.1 1.4-2s-.6-1.7-1.4-2z" fill-opacity=".5"/>
</svg>`;
const BAR_PARTS = {
  ink: `<b>9:41</b>${ICONS}`,
  island: "<i></i>",
};
const barHtml = (part, { width, bar }, density) => `<!doctype html><style>
html,body{margin:0;background:#000;overflow:hidden}
div{position:absolute;left:0;top:0;width:${width}px;height:${bar}px;transform:scale(${density});transform-origin:0 0}
b{position:absolute;left:26px;width:80px;top:19px;text-align:center;font:600 17px/22px system-ui,sans-serif;letter-spacing:-.02em;color:#fff}
svg{position:absolute;right:26px;top:23px}
i{position:absolute;left:50%;top:11px;width:124px;height:36px;margin-left:-62px;border-radius:18px;background:#fff}
</style><div>${BAR_PARTS[part]}</div>`;

// The status bar's drawings, white where they show, kept in `dir`.
async function drawBar(browser, dir, phone, density) {
  const files = {};
  let page;
  for (const part of Object.keys(BAR_PARTS)) {
    const html = barHtml(part, phone, density);
    files[part] = path.join(dir, `phone-${part}-${crypto.createHash("sha1").update(html).digest("hex").slice(0, 10)}.png`);
    if (fs.existsSync(files[part])) continue;
    fs.mkdirSync(dir, { recursive: true });
    page ||= await browser.newPage({ viewport: { width: phone.width * density, height: phone.bar * density }, deviceScaleFactor: 1 });
    await page.setContent(html);
    await page.screenshot({ path: files[part] });
  }
  await page?.close();
  return files;
}

// ffmpeg inputs and filter that put the bar on top of the page as it is
// recorded, in the page's own YUV so no colour changes. The bar takes the
// colour of the page's top left corner, as a phone's does, so it follows the
// page into a dark screen; the clock and icons are dark on a light one.
function barGraph(files, phone, density) {
  const w = phone.width * density;
  const h = phone.bar * density;
  const mask = "format=gray,mergeplanes=0x000000:yuv444p";
  return {
    inputs: ["-i", files.ink, "-i", files.island],
    filter: [
      "[0:v]split[page][top]",
      `[top]crop=8:4:12:0,scale=1:1:flags=area,scale=${w}:${h}:flags=neighbor,format=yuv444p|yuvj444p,split=3[bar][a][b]`,
      "[a]lutyuv=y='if(gt(val,150),20,250)':u=128:v=128[ink]",
      "[b]lutyuv=y=0:u=128:v=128[black]",
      `[1:v]${mask}[im]`,
      `[2:v]${mask}[bm]`,
      "[bar][ink][im]maskedmerge[t]",
      "[t][black][bm]maskedmerge[top2]",
      "[page]format=yuv444p|yuvj444p[p2]",
      "[top2][p2]vstack[v]",
    ].join(";"),
    label: "[v]",
  };
}

// The page as the phone shows it, on Chromium's own device emulation:
// Playwright's needs a fixed viewport, which would record at half the size.
async function emulate(page, phone, density) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setDeviceMetricsOverride", { width: phone.width, height: phone.height - phone.bar, deviceScaleFactor: density, mobile: true, screenWidth: phone.width, screenHeight: phone.height });
  await cdp.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  return cdp;
}

// A finger in the mouse's place: it touches the page only between down and up,
// so moving to a button tells the page nothing.
function finger(cdp) {
  let at = { x: 0, y: 0 };
  let on = false;
  const send = (type) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [at] });
  return {
    async move(x, y) {
      at = { x, y };
      if (on) await send("touchMove");
    },
    async down() {
      on = true;
      await send("touchStart");
    },
    async up() {
      on = false;
      await send("touchEnd");
    },
  };
}

// The drawn finger, a soft dot in place of the arrow (overlay.js installStage
// draws both), seen only while it moves, touches or has just done so.
const DOT = 44;
const FINGER = {
  stage: { cursorSvg: "", hotspot: { x: 20, y: 20 }, scale: 40 / DOT },
  css: `#explaincast-cursor { box-sizing: border-box; border-radius: 50%; background: rgba(120,120,128,.42); border: 2px solid rgba(255,255,255,.9); opacity: 0; }
#explaincast-ring { border-color: rgba(120,120,128,.8); }`,
};
function installFinger() {
  const dot = document.getElementById("explaincast-cursor");
  const fade = 180;
  let shown = null;
  window.__lcFinger = (ms) => {
    const up = shown?.playState === "running";
    shown?.cancel();
    const all = ms + 2 * fade;
    shown = dot.animate([{ opacity: up ? 1 : 0 }, { opacity: 1, offset: fade / all }, { opacity: 1, offset: 1 - fade / all }, { opacity: 0 }], all);
  };
}

// In the page: what its top shows, to tell when a tap opened another screen.
function topOfPage() {
  const seen = (x, y) => {
    const el = document.elementFromPoint(innerWidth * x, y);
    return !el || el === document.body || el === document.documentElement ? "" : `${el.tagName} ${(el.innerText || "").slice(0, 80)}`;
  };
  return [seen(0.2, 30), seen(0.5, 30), seen(0.2, 70), seen(0.5, 70)].join("|");
}

module.exports = { topOfPage, PHONES, phoneOf, deviceProblem, phoneShell, drawBar, barGraph, emulate, finger, FINGER, installFinger };
