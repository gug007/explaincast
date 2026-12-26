const test = require("node:test");
const assert = require("node:assert");
const { ICONS, countText, emptyStage } = require("../skills/explaincast/idea/stage.js");

test("the icons a screen usually needs are there", () => {
  for (const name of ["monitor", "terminal", "folder", "mail", "search", "settings", "user", "bell", "lock"]) assert.ok(ICONS[name], name);
});

test("a counted number keeps the decimals of the number it is heading for", () => {
  assert.strictEqual(countText(1234.4, 8400, { prefix: "$" }), "$1,234");
  assert.strictEqual(countText(0.5, 1.25, { suffix: " s" }), "0.50 s");
  assert.strictEqual(countText(34, 34, { prefix: "£", places: 2 }), "£34.00");
});

test("an empty stage is reported on the second mostly empty line, not on the full lines after it", () => {
  const W = 1100, H = 620;
  const half = { right: 520, bottom: 330 }, full = { right: 1056, bottom: 590 };
  let count = 0;
  const warned = [half, half, full, full].map((end) => {
    const seen = emptyStage(count, end, W, H);
    count = seen.count;
    return seen.warn;
  });
  assert.deepStrictEqual(warned, [false, true, false, false]);
});

test("a stage full in only one direction still counts as mostly empty", () => {
  assert.strictEqual(emptyStage(0, { right: 1056, bottom: 300 }, 1100, 620).count, 1);
  assert.strictEqual(emptyStage(0, { right: 400, bottom: 590 }, 1100, 620).count, 1);
  assert.strictEqual(emptyStage(0, { right: 1056, bottom: 590 }, 1100, 620).count, 0);
});
