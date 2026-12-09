const test = require("node:test");
const assert = require("node:assert");
const { Stage } = require("../skills/explaincast/scripts/lib/stage");
const { Timing } = require("../skills/explaincast/scripts/lib/words");

const said = (text, step = 0.5) => text.split(" ").map((word, i) => ({ word, start: i * step, end: i * step + 0.3 }));

// A target that answers at once, or shows `sel` only `ms` after it is asked.
function target({ fast, appearsAfter = 0 } = {}) {
  const s = new Stage({ fast, origin: { w: 1100, h: 620 }, box: { x: 0, y: 0, w: 2200, h: 1240 }, out: { width: 2200, height: 1240 } });
  s.t0 = s.now();
  s.log = () => {};
  s.glide = async () => {};
  s.pressAt = async () => {};
  let shown = null;
  s.locate = async () => {
    shown ??= Date.now() + appearsAfter;
    return Date.now() >= shown ? { x: 10, y: 10, w: 40, h: 20 } : null;
  };
  return s;
}

test("outside a check the clock is the wall clock and a wait really waits", async () => {
  const t = new Timing();
  const start = Date.now();
  await t.hold(60);
  await t.pause(30);
  t.jump(5000);
  assert.ok(Date.now() - start >= 85, "both waits slept");
  assert.ok(Math.abs(t.now() - Date.now()) <= 1, "nothing moved the clock");
});

test("a check jumps the narration's waits and a step's pauses, and counts them whole", async () => {
  const t = new Timing({ fast: true });
  const start = t.now();
  const wall = Date.now();
  await t.hold(5000);
  await t.pause(350);
  assert.ok(Date.now() - wall < 400, "it did not wait them out");
  assert.ok(Math.abs(t.now() - start - 5350) < 40, `the clock moved ${t.now() - start} ms`);
});

test("a check lands a word late exactly when the take would", async () => {
  const warnings = [];
  const s = target({ fast: true });
  s.warn = (kind, message) => warnings.push(message);
  s.beginLine({ id: "a", text: "Now press Save and then wait a little while longer", words: said("Now press Save and then wait a little while longer"), ms: 5000 });
  await s.moveTo("#a", { ms: 2400 });
  await s.click("#save", { cue: "Save", ms: 300 });
  // "Save" is said 1 s in and the click needs 460 ms to reach it: 2.4 s of glide is 1.86 s too many.
  assert.match(warnings[0], /"Save" lands 1\.9 s late/);
});

test("waiting on the page after a jump is time the take spent in that jump", async () => {
  const s = target({ fast: true, appearsAfter: 300 });
  s.beginLine({ id: "a", text: "x", ms: 4000 });
  await s.holdUntil(2000);
  const before = s.now();
  await s.waitFor("#late");
  assert.ok(s.now() - before < 60, `the wait added ${s.now() - before} ms`);
});

test("a press starts something new, so the page's wait after it counts", async () => {
  const s = target({ fast: true, appearsAfter: 300 });
  s.beginLine({ id: "a", text: "x", ms: 4000 });
  await s.holdUntil(2000);
  s.spend();
  const before = s.now();
  await s.waitFor("#late");
  assert.ok(s.now() - before >= 280, `the wait added only ${s.now() - before} ms`);
});
