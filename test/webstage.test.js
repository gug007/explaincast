const test = require("node:test");
const assert = require("node:assert");
const { WebStage } = require("../skills/explaincast/scripts/lib/webstage");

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
