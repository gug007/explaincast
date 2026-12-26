const test = require("node:test");
const assert = require("node:assert");
const { OUT, ZOOM } = require("../skills/explaincast/scripts/lib/layout");
const { qualityOf, qualityProblem, recordingOf, lacks, checksOf, encodeArgs, zoomsAt } = require("../skills/explaincast/scripts/lib/quality");
const { frameBox, videoGraph } = require("../skills/explaincast/scripts/lib/compose");
const { cameraKeys } = require("../skills/explaincast/scripts/lib/vertical");
const { cardLook } = require("../skills/explaincast/scripts/lib/cards");
const { checkVideo } = require("../skills/explaincast/scripts/lib/lint");
const { Stage } = require("../skills/explaincast/scripts/lib/stage");
const { Timing } = require("../skills/explaincast/scripts/lib/words");

const web = { type: "web", url: "http://localhost:3000" };
const frame = { width: 1100, height: 620 };

test("a video without a quality is normal, which is the picture explaincast has always made", () => {
  const q = qualityOf({});
  assert.strictEqual(q.name, "normal");
  assert.deepStrictEqual(q.drawn, OUT);
  assert.strictEqual(q.zoom, ZOOM);
  assert.deepStrictEqual(encodeArgs(q), ["-c:v", "libx264", "-preset", "medium", "-crf", "18"]);
  assert.deepStrictEqual(encodeArgs(q, { master: true }).slice(-1), ["12"]);
  assert.deepStrictEqual(recordingOf({ target: web }), { density: ZOOM, quick: false });
  assert.strictEqual(cardLook(undefined, q.scale), cardLook(), "cards already drawn stay good");
  const zooms = [{ cx: 448, cy: 492 }];
  assert.strictEqual(zoomsAt(zooms, q), zooms);
});

test("every quality makes a video of the same size, and high composes it larger where the take has the pixels", () => {
  const make = (quality, target, timeline) => qualityOf({ quality, target }, timeline);
  for (const name of ["low", "normal"]) assert.deepStrictEqual(make(name, web).drawn, OUT, name);
  const high = make("high", web);
  assert.strictEqual(high.scale, 1.5);
  const box = frameBox(OUT, frame, ZOOM);
  const at = frameBox(high.drawn, frame, high.zoom);
  for (const k of ["x", "y", "w", "h"]) assert.strictEqual(at[k], box[k] * 1.5, k);
  assert.deepStrictEqual(zoomsAt([{ id: "a#1", scale: 1.8, cx: 1000, cy: 400 }], high), [{ id: "a#1", scale: 1.8, cx: 1500, cy: 600 }]);
  assert.notStrictEqual(cardLook(undefined, high.scale), cardLook(), "its cards are drawn again");
  assert.strictEqual(make("high", { type: "window", app: "Notes" }).scale, 1, "a window has no more pixels to show");
  assert.strictEqual(make("high", web, { density: 2 }).scale, 1, "nor has a normal take");
  assert.strictEqual(make("normal", web, { density: 3 }).scale, 1, "and normal takes no more than it needs");
  assert.ok(Object.values(frameBox(high.drawn, { width: 701, height: 431 }, high.zoom)).every(Number.isInteger), "an odd window lands on whole pixels");
});

test("a picture composed larger is written at the video's size, and one that is not goes out as it was", () => {
  const graph = (out, size) => videoGraph({ out, size, canvas: "c.png", shadow: "s.png", mask: "m.png", box: { x: 0, y: 0, w: 100, h: 100 }, totalMs: 1000 }).filter.split(";").at(-1);
  assert.match(graph({ width: 3840, height: 2160 }, OUT), /^\[v0\]scale=2560:1440:flags=lanczos:out_color_matrix=bt709:out_range=tv,format=yuv420p/);
  assert.match(graph(OUT, OUT), /^\[v0\]scale=out_color_matrix=bt709/);
  assert.strictEqual(graph(OUT), graph(OUT, OUT));
});

test("a take stands in only for a quality that asks for no more than it has", () => {
  const need = (quality, target = web) => recordingOf({ quality, target });
  const old = {};
  const quick = { density: 2, quick: { realMs: 9000 } };
  const dense = { density: 3 };
  assert.strictEqual(lacks(old, need("normal")), null, "a take from before qualities is a normal one");
  assert.strictEqual(lacks(old, need("low")), null, "and does for low");
  assert.match(lacks(old, need("high")), /recorded at 2x, not 3x/);
  assert.strictEqual(lacks(quick, need("low")), null);
  assert.match(lacks(quick, need("normal")), /recorded quickly/);
  assert.match(lacks(quick, need("high")), /recorded quickly/);
  assert.strictEqual(lacks(dense, need("normal")), null, "a high take renders at any quality");
  assert.strictEqual(lacks(old, need("high", { type: "window", app: "Notes" })), null, "a window is recorded at its screen's own density");
});

test("low leaves out the checks, but still reads the screen for \"hide\" terms", () => {
  const checks = (video) => checksOf(qualityOf(video), video);
  assert.strictEqual(checks({ quality: "low" }), "none");
  assert.strictEqual(checks({ quality: "low", hide: [] }), "none");
  assert.strictEqual(checks({ quality: "low", hide: ["Acme"] }), "screen");
  for (const quality of [undefined, "normal", "high"]) assert.strictEqual(checks({ quality }), "all", String(quality));
});

test('"quality" is low, normal or high', () => {
  assert.strictEqual(qualityProblem(undefined), null);
  assert.match(qualityProblem("toString"), /low, normal, high/);
  assert.throws(() => qualityOf({ quality: "ultra" }), /video\.json "quality" is low, normal, high \(got "ultra"\)/);
  const video = { title: "A", target: web, narration: [{ id: "a", text: "Click Start to begin." }] };
  assert.deepStrictEqual(checkVideo({ ...video, quality: "high" }, { async a() {} }).errors, []);
  assert.match(checkVideo({ ...video, quality: 2 }, { async a() {} }).errors.join("\n"), /"quality" is low, normal, high \(got 2\)/);
});

test("the vertical cut's square moves at the same moments on a denser take", () => {
  const box = { x: 180, y: 100, w: 2200, h: 1240 };
  const moves = [{ startMs: 1000, ms: 750, x: 180 + 1100 + 700, y: 500 }, { startMs: 3000, ms: 750, x: 180 + 1100 + 460, y: 500 }];
  const at = (k) => cameraKeys({ moves, cap: { w: 2200 * k, h: 1240 * k }, box }).keys;
  assert.ok(at(1).length > 0);
  assert.deepStrictEqual(at(1.5), at(1).map((k) => ({ ...k, cx: k.cx * 1.5, cy: k.cy * 1.5 })));
});

test("a quick take jumps a wait but keeps a step's pause at its real length", async () => {
  const t = new Timing({ quick: true });
  const start = t.now();
  const wall = Date.now();
  await t.hold(5000);
  assert.ok(Date.now() - wall < 2500, "the wait was jumped");
  await t.pause(150);
  assert.ok(Date.now() - wall >= 145, "the pause was not");
  assert.ok(Math.abs(t.now() - start - 5150) < 80, `the clock moved ${t.now() - start} ms`);
});

test("a slow Mac adds nothing to a quick take's clock, and a real take keeps the wall clock", async () => {
  const slow = () => new Promise((r) => setTimeout(r, 200));
  const t = new Timing({ quick: true });
  const start = t.now();
  await t.lasting(50, slow);
  assert.ok(t.now() - start < 130, `the clock moved ${t.now() - start} ms for a 50 ms step`);
  const real = new Timing();
  const from = real.now();
  await real.lasting(50, slow);
  assert.ok(real.now() - from >= 195);
});

test("a quick take's clock stands still while it waits on the page after a jump, then goes on from there", async () => {
  const s = new Stage({ quick: true, origin: { w: 1100, h: 620 }, box: { x: 0, y: 0, w: 2200, h: 1240 }, out: OUT });
  s.log = () => {};
  s.t0 = s.now();
  let shown = false;
  s.locate = async () => (shown ? { x: 0, y: 0, w: 10, h: 10 } : null);
  s.beginLine({ id: "a", text: "x", ms: 4000 });
  await s.holdUntil(2000);
  const before = s.now();
  const seen = [];
  const watch = setInterval(() => seen.push(s.now()), 20);
  setTimeout(() => (shown = true), 250);
  await s.waitFor("#late");
  clearInterval(watch);
  assert.ok(seen.length > 5 && seen.every((ms) => ms - before < 80), `it ran on to ${Math.max(...seen) - before} ms`);
  assert.ok(s.now() - before < 120);
  s.locate = async () => null;
  await assert.rejects(s.waitFor("#never", 100), /never became visible/);
  assert.strictEqual(s.waitFrom, null, "a wait that gave up ends too");
});
