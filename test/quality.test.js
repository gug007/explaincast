const test = require("node:test");
const assert = require("node:assert");
const { OUT, ZOOM } = require("../skills/explaincast/scripts/lib/layout");
const { qualityOf, qualityProblem, recordingOf, lacks, encodeArgs, zoomsAt } = require("../skills/explaincast/scripts/lib/quality");
const { frameBox } = require("../skills/explaincast/scripts/lib/compose");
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
  assert.deepStrictEqual(q.out, OUT);
  assert.strictEqual(q.zoom, ZOOM);
  assert.deepStrictEqual(encodeArgs(q), ["-c:v", "libx264", "-preset", "medium", "-crf", "18"]);
  assert.deepStrictEqual(encodeArgs(q, { master: true }).slice(-1), ["12"]);
  assert.deepStrictEqual(recordingOf({ target: web }), { density: ZOOM, quick: false });
  assert.strictEqual(cardLook(undefined, q.scale), cardLook(), "cards already drawn stay good");
  const zooms = [{ cx: 448, cy: 492 }];
  assert.strictEqual(zoomsAt(zooms, q), zooms);
});

test("low and high draw the same layout at 720p and 4K", () => {
  const low = qualityOf({ quality: "low" });
  const high = qualityOf({ quality: "high" });
  assert.deepStrictEqual(low.out, { width: 1280, height: 720 });
  assert.deepStrictEqual(high.out, { width: 3840, height: 2160 });
  const box = frameBox(OUT, frame, ZOOM);
  for (const q of [low, high]) {
    const at = frameBox(q.out, frame, q.zoom);
    for (const k of ["x", "y", "w", "h"]) assert.strictEqual(at[k], box[k] * q.scale, `${q.name} ${k}`);
    assert.deepStrictEqual(zoomsAt([{ id: "a#1", scale: 1.8, cx: 1000, cy: 400 }], q), [{ id: "a#1", scale: 1.8, cx: 1000 * q.scale, cy: 400 * q.scale }]);
    assert.notStrictEqual(cardLook(undefined, q.scale), cardLook(), "cards of another size are drawn again");
  }
  assert.ok(Object.values(frameBox(low.out, { width: 701, height: 431 }, low.zoom)).every(Number.isInteger), "an odd window lands on whole pixels");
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
