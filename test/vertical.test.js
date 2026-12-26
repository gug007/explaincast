const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");
const { cameraKeys, phoneView, eyebrows, phrases, captionShots } = require("../skills/explaincast/scripts/lib/vertical");
const { chapterMarks } = require("../skills/explaincast/scripts/lib/chapters");
const { checkVideo } = require("../skills/explaincast/scripts/lib/lint");
const { Stage } = require("../skills/explaincast/scripts/lib/stage");

// The default frame: a 2200×1240 take at 180,100 in the 2560×1440 picture.
const cap = { w: 2200, h: 1240 };
const box = { x: 180, y: 100, w: 2200, h: 1240 };
const at = (x, y) => ({ x: x + box.x, y: y + box.y });

test("the square stays put while the pointer works near its middle", () => {
  const { view, keys } = cameraKeys({ moves: [{ startMs: 1000, ms: 600, ...at(1200, 400) }], cap, box });
  assert.deepStrictEqual([view.w, view.h], [1240, 1240]);
  assert.deepStrictEqual(keys, []);
});

test("the square follows the pointer to an edge and stops at the take's side", () => {
  const { keys } = cameraKeys({ moves: [{ startMs: 1000, ms: 750, ...at(2150, 300) }], cap, box });
  assert.deepStrictEqual(keys, [{ startMs: 1000, ms: 900, cx: 2200 - 620, cy: 620, scale: 1 }]);
});

test("a zoom holds the square on its target, and a zoom out hands it back to the pointer", () => {
  const moves = [
    { startMs: 2000, ms: 500, ...at(300, 200) },
    { startMs: 4000, ms: 500, ...at(2000, 900) },
  ];
  const zooms = [
    { startMs: 1500, ms: 800, scale: 1.8, cx: 800 + box.x, cy: 300 + box.y },
    { startMs: 5000, ms: 600, scale: 1, cx: 1280, cy: 720 },
  ];
  const { keys } = cameraKeys({ moves, zooms, cap, box });
  assert.deepStrictEqual(keys, [
    { startMs: 1500, ms: 800, cx: 800, cy: 300, scale: 1.8 },
    { startMs: 5000, ms: 600, cx: 1580, cy: 620, scale: 1 },
  ]);
});

test("a take without a pointer path keeps the square in the middle", () => {
  assert.deepStrictEqual(cameraKeys({ cap, box }).keys, []);
});

test("a phone's screen follows the finger down, only slides for a zoom, and goes back up when a tap opens another screen", () => {
  const phone = { w: 1170, h: 2532 };
  const at = (x, y) => ({ x, y });
  const view = phoneView(phone);
  assert.deepStrictEqual([view.w, view.h], [1170, 2080], "the picture's shape, as wide as the screen");
  const { start, keys } = cameraKeys({
    cap: phone,
    box: { x: 0, y: 0, ...phone },
    view,
    moves: [
      { startMs: 1000, ms: 750, ...at(1100, 700) },
      { startMs: 3000, ms: 750, ...at(1000, 2450) },
      { startMs: 5000, ms: 500, home: true },
      { startMs: 6000, ms: 500, home: true },
    ],
    zooms: [{ startMs: 7000, ms: 700, scale: 1.8, cx: 600, cy: 1200 }, { startMs: 9000, ms: 700, scale: 1, cx: 585, cy: 1266 }],
  });
  assert.strictEqual(Math.round(start.cy - view.h * view.eye), 0, "it starts at the top");
  assert.deepStrictEqual(keys.map((k) => [k.startMs, k.scale]), [[3000, 1], [5000, 1], [7000, 1], [9000, 1]]);
  const top = keys[0].cy - view.h * view.eye;
  const captionsAt = top + (1450 / 1920) * view.h;
  assert.ok(Math.abs(captionsAt - phone.h) < 2, "the end of the screen stops where the captions start");
  assert.strictEqual(keys[1].cy, start.cy);
  assert.strictEqual(keys[2].cy, 1200);
});

test("the line above the title names the brand, then each chapter by number", () => {
  const video = { narration: [{ id: "a", text: "x" }, { id: "b", text: "y", chapter: "Find it" }, { id: "c", text: "z", chapter: "Send it" }] };
  const timeline = { totalMs: 30000, lines: [{ id: "a", startMs: 500, ms: 4000 }, { id: "b", startMs: 5300, ms: 9000 }, { id: "c", startMs: 15700, ms: 9000 }] };
  const list = chapterMarks(timeline, video).filter((c) => c.from !== "start");
  assert.deepStrictEqual(eyebrows({ list, brand: "Acme", endMs: 28000 }), [
    { startMs: 0, text: "Acme", n: null, ms: 5300 },
    { startMs: 5300, text: "Find it", n: 1, ms: 10400 },
    { startMs: 15700, text: "Send it", n: 2, ms: 12300 },
  ]);
  assert.deepStrictEqual(eyebrows({ list: list.slice(0, 1), brand: null, endMs: 28000 }), []);
});

test("captions come a short phrase at a time, one picture per spoken word", () => {
  const words = ["Click", "New", "invoice,", "then", "pick", "the", "customer."].map((text, i) => ({ text, ms: 1000 + i * 300 }));
  assert.deepStrictEqual(phrases(words, 20).map((g) => g.map((w) => w.text).join(" ")), ["Click New invoice,", "then pick the", "customer."]);
  const shots = captionShots([{ startMs: 1000, endMs: 3500, words }], 20);
  assert.strictEqual(shots.length, 7);
  assert.deepStrictEqual(shots[1], { startMs: 1300, ms: 300, words: ["Click", "New", "invoice,"], lit: 1 });
  assert.deepStrictEqual(shots.at(-1), { startMs: 2800, ms: 700, words: ["customer."], lit: 0 });
});

test("the take keeps the pointer's path in the picture's pixels, from the narration clock on", () => {
  const s = new Stage({ origin: { w: 1100, h: 620 }, box });
  s.notePointer(100, 100, 750);
  assert.deepStrictEqual(s.moves, []);
  s.t0 = Date.now() - 2000;
  s.notePointer(550, 310, 750);
  assert.strictEqual(s.moves.length, 1);
  assert.deepStrictEqual({ ...s.moves[0], startMs: 0 }, { startMs: 0, ms: 750, x: 1280, y: 720 });
  assert.ok(Math.abs(s.moves[0].startMs - 2000) < 100);
});

test('video.json "vertical" is true or false, and new.js --vertical sets it', (t) => {
  const video = { title: "A", target: { type: "web", url: "http://localhost:3000" }, narration: [{ id: "a", text: "Click Start to begin." }] };
  const beats = { async a() {} };
  assert.deepStrictEqual(checkVideo({ ...video, vertical: true }, beats).errors, []);
  assert.match(checkVideo({ ...video, vertical: "yes" }, beats).errors.join("\n"), /"vertical" is true or false/);
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "explaincast-vertical-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const NEW = path.join(__dirname, "../skills/explaincast/scripts/new.js");
  const dir = execFileSync(process.execPath, [NEW, "A short", "--url", "http://localhost:3000", "--vertical"], { cwd: root, env: { ...process.env, EXPLAINCAST_DIR: root }, encoding: "utf8" }).trim().split("\n").pop();
  assert.strictEqual(JSON.parse(fs.readFileSync(path.join(dir, "video.json"), "utf8")).vertical, true);
});
