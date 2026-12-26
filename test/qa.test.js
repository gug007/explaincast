const test = require("node:test");
const assert = require("node:assert");
const { voiceCheck, screenHits } = require("../skills/explaincast/scripts/lib/qa");

const heard = (text, step = 300) => text.split(" ").map((word, i) => ({ word, start: (i * step) / 1000, end: (i * step + 250) / 1000 }));

test("a spelling difference is a NOTE that gives the heard entry to add", () => {
  const [c] = voiceCheck([{ id: "title", text: "Find an apartment on Karutsa-patoghits dot am today.", words: heard("Find an apartment on KarucaPatogac am today.") }]);
  assert.strictEqual(c.level, "NOTE");
  assert.match(c.message, /^line "title": heard as other words/);
  assert.match(c.message, /\n {2}wrote {2}…an apartment on \[Karutsa-patoghits dot\] am today\.\n {2}heard {2}…an apartment on \[KarucaPatogac\] am today\.\n/);
  assert.match(c.message, /"heard": \{ "karucapatogac": "karutsa patoghits dot" \}/);
});

test("words the voice skipped stay a WARN, and a clean line is OK", () => {
  const [c] = voiceCheck([{ id: "end", text: "Save it now. Then close it.", words: heard("Save it now.") }]);
  assert.strictEqual(c.level, "WARN");
  assert.match(c.message, /the voice skipped words/);
  assert.doesNotMatch(c.message, /"heard"/);
  const ok = voiceCheck([{ id: "a", text: "Save it now.", words: heard("Save it now.") }]);
  assert.deepStrictEqual(ok.map((x) => x.level), ["OK"]);
});

test("the voice check reads what the voice was asked to say", () => {
  const [c] = voiceCheck([{ id: "a", text: "Restart nginx now.", words: heard("Restart engine x now.") }], { nginx: "engine x" });
  assert.strictEqual(c.level, "OK");
});

test("a hide term is found on screen whatever its apostrophe, accents or ё", () => {
  const found = (screen, term) => screenHits(screen, [], [term]).map((h) => h.key);
  assert.deepStrictEqual(found("З'явиться звіт", "зʼявиться"), ["hide:зʼявиться"]);
  assert.deepStrictEqual(found("Менеджер: Алена", "Алёна"), ["hide:Алёна"]);
  assert.deepStrictEqual(found("Open Café Nero", "cafe nero"), ["hide:cafe nero"]);
  assert.deepStrictEqual(found("Open the settings", "Acme"), []);
});

test("a take's notes are NOTEs in the report, and only its warnings are WARNs", () => {
  const { takeChecks } = require("../skills/explaincast/scripts/lib/qa");
  const note = { kind: "page", line: "open", message: '"Total" is under #dialog as the line ends' };
  assert.deepStrictEqual(takeChecks({ notes: [note] }).map((c) => c.level), ["OK", "NOTE"]);
  assert.match(takeChecks({ notes: [note] })[1].message, /under #dialog .*\(line "open"\)$/);
  const warning = { kind: "click", line: "save", message: "click on Save did not take" };
  assert.deepStrictEqual(takeChecks({ warnings: [warning], notes: [note] }).map((c) => c.level), ["WARN", "NOTE"]);
  assert.deepStrictEqual(takeChecks({}).map((c) => c.level), ["OK"]);
});
