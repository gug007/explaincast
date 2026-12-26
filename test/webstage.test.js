const test = require("node:test");
const assert = require("node:assert");
const { WebStage, watchTimers } = require("../skills/explaincast/scripts/lib/webstage");

// The page's side of idea/stage.js lint(): what it reports at a line's end.
const pageSaying = (issues) => ({ evaluate: async () => issues });
const stageFor = (issues) => new WebStage(pageSaying(issues), { origin: { w: 1100, h: 620 }, pageChecks: true, noCursor: true });

test("a dialog opened over text is a note: the take goes on with no warning", async () => {
  const stage = stageFor([{ note: '"Total" is under #dialog as the line ends; if it should show, raise it (z-index) or move one of them' }]);
  stage.line = { id: "open", text: "Open the refund dialog." };
  await stage.endLine();
  assert.deepStrictEqual(stage.warnings, []);
  assert.deepStrictEqual(stage.notes.map((n) => [n.kind, n.line]), [["page", "open"]]);
  assert.match(stage.notes[0].message, /under #dialog/);
});

test("what the page warns of is still a warning", async () => {
  const stage = stageFor(['"Total" runs off the stage']);
  stage.line = { id: "open", text: "Open it." };
  await stage.endLine();
  assert.deepStrictEqual([stage.warnings.length, stage.notes.length], [1, 0]);
});

// A quick take's stage on a page that is busy, loading or drawing as asked.
function quickStage({ busy = () => false, changedAt = () => 0 } = {}) {
  const page = { evaluate: async () => busy() };
  const stage = new WebStage(page, { quick: true, origin: { w: 1100, h: 620 }, capture: { get changedAt() { return changedAt(); } } });
  stage.log = () => {};
  return stage;
}
const took = async (fn) => {
  const start = Date.now();
  await fn();
  return Date.now() - start;
};

test("a quick take's wait ends once the page is still, and lets what is under way play out first", async () => {
  const [idle, moving, drawing] = await Promise.all([
    took(() => quickStage().still(5000)),
    took(() => { const end = Date.now() + 400; return quickStage({ busy: () => Date.now() < end }).still(5000); }),
    took(() => { const end = Date.now() + 400; return quickStage({ changedAt: () => Math.min(Date.now(), end) }).still(5000); }),
  ]);
  assert.ok(idle < 1500, `a still page took ${idle} ms`);
  assert.ok(moving >= 390 && moving < 2000, `an animation of 400 ms took ${moving} ms`);
  assert.ok(drawing >= 500 && drawing < 2000, `400 ms of drawing took ${drawing} ms`);
});

test("a quick take waits for a request, but not on a page that never stops, and never longer than the line", async () => {
  const loading = quickStage();
  loading.requests.set("a", Date.now());
  setTimeout(() => loading.requests.clear(), 400);
  const old = quickStage();
  old.requests.set("a long poll", Date.now() - 20000);
  const [request, poll, spinner, short] = await Promise.all([
    took(() => loading.still(5000)),
    took(() => old.still(5000)),
    took(() => quickStage({ changedAt: () => Date.now() }).still(5000)),
    took(() => quickStage({ busy: () => true }).still(300)),
  ]);
  assert.ok(request >= 390 && request < 2000, `a request of 400 ms took ${request} ms`);
  assert.ok(poll < 1000, `a long poll held it for ${poll} ms`);
  assert.ok(spinner >= 1100 && spinner < 3000, `a spinner held it for ${spinner} ms`);
  assert.ok(short >= 290 && short < 1500, `a wait of 300 ms took ${short} ms`);
});

test("a zoom that has not landed is aimed before a quick take jumps", async () => {
  const stage = quickStage();
  let aimed = false;
  stage.pending.push(stage.landed(700).then(() => (aimed = true)));
  const ms = await took(() => stage.still(5000));
  assert.ok(aimed && ms < 650, `aimed: ${aimed}, after ${ms} ms`);
});

test("the timers a page is about to act on are counted, and a poll's or a far one's are not", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const window = { setTimeout, clearTimeout };
  const was = globalThis.window;
  globalThis.window = window;
  t.after(() => (globalThis.window = was));
  watchTimers(1500);
  const due = () => window.__lcTimers();
  const ran = [];
  window.setTimeout((x) => ran.push(x), 900, "saved");
  assert.ok(due());
  t.mock.timers.tick(900);
  assert.deepStrictEqual([ran, due()], [["saved"], false]);
  window.setTimeout(() => {}, 4000);
  assert.ok(!due(), "a toast that closes in 4 s");
  const poll = () => window.setTimeout(poll, 500);
  poll();
  assert.ok(due(), "a loop's first turn looks like any other timer");
  t.mock.timers.tick(500);
  assert.ok(!due(), "its next ones do not");
  t.mock.timers.tick(500);
  assert.ok(!due());
  window.clearTimeout(window.setTimeout(() => {}, 100));
  assert.ok(!due(), "a cleared one");
});
