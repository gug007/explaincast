const { describe, test } = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");
const { chromium, CHROME } = require("../skills/explaincast/scripts/lib/browser");
const { frameFor, OUT, ZOOM } = require("../skills/explaincast/scripts/lib/layout");
const { frameBox, pageBox } = require("../skills/explaincast/scripts/lib/compose");
const { openWeb } = require("../skills/explaincast/scripts/lib/webstage");
const { Recorder } = require("../skills/explaincast/scripts/lib/recorder");
const { PHONES, drawBar, barGraph } = require("../skills/explaincast/scripts/lib/phone");

const NEEDS = { skip: !CHROME && "Playwright's Chromium is not installed" };
const frame = frameFor({ target: { type: "web", device: "iphone" } });

function tmpDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "explaincast-phone-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test("the phone stands whole in the picture, its page under the status bar", () => {
  const box = frameBox(OUT, frame, ZOOM);
  assert.deepStrictEqual(box, { x: 984, y: 80, w: 592, h: 1280 });
  const page = pageBox(box, frame);
  assert.strictEqual(page.y + page.h, box.y + box.h);
  assert.ok(Math.abs(page.h / page.w - 790 / 390) < 0.01);
  const plain = frameFor({ target: { type: "web" } });
  assert.deepStrictEqual(pageBox(frameBox(OUT, plain, ZOOM), plain), { x: 180, y: 100, w: 2200, h: 1240 });
});

const PAGE = `<!doctype html><meta name="viewport" content="width=device-width"><style>
  body { margin: 0; height: 2000px } h1 { margin: 0; font-size: 60px } .row { display: flex; overflow-x: auto; scroll-snap-type: x mandatory } .row div { flex: 0 0 100%; height: 100px; scroll-snap-align: start }
  #sheet { position: fixed; inset: 0; background: #123; display: none }</style>
  <h1>Shop</h1><button id="add" style="width:200px;height:60px">Add</button><div class="row" id="row"><div>1</div><div>2</div></div><button id="open" style="width:200px;height:60px">Open</button><div id="sheet"><h1>Basket</h1></div>
  <script>window.seen = []; for (const e of ["touchstart", "touchend", "click"]) document.getElementById("add").addEventListener(e, () => seen.push(e)); document.getElementById("open").onclick = () => (document.getElementById("sheet").style.display = "block");</script>`;

test("a page in a phone has its size and touch, and a finger taps, swipes and is gone again", NEEDS, async (t) => {
  const dir = tmpDir(t);
  fs.mkdirSync(path.join(dir, "video"));
  fs.writeFileSync(path.join(dir, "video/page.html"), PAGE);
  const target = await openWeb({ video: { target: { type: "web", file: "page.html", device: "iphone" } }, dir: path.join(dir, "video"), frame, log: () => {} });
  t.after(() => target.close());
  assert.strictEqual(target.density, 3);
  const stage = target.stage({ log: () => {}, box: pageBox(frameBox(OUT, frame, ZOOM), frame), out: OUT });
  await stage.install();
  stage.t0 = Date.now();
  const { page } = target.hooks;
  assert.deepStrictEqual(await page.evaluate(() => [innerWidth, innerHeight, devicePixelRatio, matchMedia("(pointer: coarse) and (hover: none)").matches, /iPhone/.test(navigator.userAgent)]), [390, 790, 3, true, true]);

  await stage.click("#add", { ms: 50 });
  assert.deepStrictEqual(await page.evaluate(() => window.seen), ["touchstart", "touchend", "click"]);
  await stage.drag("#row", "#row", { at: [0.9, 0.5], dropAt: [0.1, 0.5], ms: 50, dragMs: 250, hold: 0, settle: 500 });
  assert.strictEqual(await page.evaluate(() => document.getElementById("row").scrollLeft), 390);
  await stage.settle();
  assert.ok(!stage.moves.some((m) => m.home), "the same screen is still there");
  await stage.click("#open", { ms: 50 });
  await stage.settle();
  assert.ok(stage.moves.at(-1).home, "another screen opened");

  const dot = () => page.evaluate(() => Number(getComputedStyle(document.getElementById("explaincast-cursor")).opacity));
  await stage.glide(200, 300, 100);
  assert.ok((await dot()) > 0.5, "seen as it moves");
  await new Promise((r) => setTimeout(r, 1300));
  assert.strictEqual(await dot(), 0, "gone once it is done");

  stage.press = stage.sendKey = async () => {};
  await stage.notePress("Enter");
  assert.deepStrictEqual(stage.presses, [], "a phone shows no key badge");
});

describe("the status bar", NEEDS, () => {
  // Records a page of one colour and reads it back: [the bar's edge, the page,
  // the clock's darkest and lightest brightness].
  async function record(t, colour) {
    const dir = tmpDir(t);
    const browser = await chromium.launch({ executablePath: CHROME, headless: true });
    t.after(() => browser.close());
    const phone = PHONES.iphone;
    const density = 1;
    const bar = barGraph(await drawBar(browser, dir, phone, density), phone, density);
    const jpg = path.join(dir, "page.jpg");
    execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", `color=${colour}:s=390x790`, "-frames:v", "1", "-pix_fmt", "yuvj420p", jpg]);
    const file = path.join(dir, "take.mkv");
    const rec = new Recorder(file, { first: true, bar });
    rec.frame({ data: fs.readFileSync(jpg), timestamp: 0 });
    await rec.stop(400);
    const size = execFileSync("ffprobe", ["-v", "error", "-count_frames", "-show_entries", "stream=width,height,nb_read_frames", "-of", "csv=p=0", file], { encoding: "utf8" }).trim();
    const y = execFileSync("ffmpeg", ["-v", "error", "-i", file, "-frames:v", "1", "-vf", "extractplanes=y", "-f", "rawvideo", "-pix_fmt", "gray", "-"]);
    const px = (x, row) => y[row * 390 + x];
    const clock = [];
    for (let row = 20; row < 42; row++) for (let x = 30; x < 100; x++) clock.push(px(x, row));
    return { size, edge: px(3, 3), page: px(200, 400), island: px(195, 30), clock: [Math.min(...clock), Math.max(...clock)] };
  }

  test("it takes the colour of a light page, with a dark clock", async (t) => {
    const r = await record(t, "0xf6f7f2");
    assert.strictEqual(r.size, "390,844,12");
    assert.ok(Math.abs(r.edge - r.page) <= 1, `bar ${r.edge}, page ${r.page}`);
    assert.ok(r.clock[0] < 60 && r.island < 12, JSON.stringify(r));
  });

  test("it takes the colour of a dark page, with a light clock", async (t) => {
    const r = await record(t, "0x10281a");
    assert.ok(Math.abs(r.edge - r.page) <= 1, `bar ${r.edge}, page ${r.page}`);
    assert.ok(r.clock[1] > 200 && r.island < 12, JSON.stringify(r));
  });
});
