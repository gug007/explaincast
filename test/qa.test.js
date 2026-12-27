const test = require("node:test");
const assert = require("node:assert");
const { voiceCheck, screenHits } = require("../skills/explaincast/scripts/lib/qa");
const { termsOf } = require("../skills/explaincast/scripts/lib/identity");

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

test("a name is found where text recognition put spaces into it", () => {
  const found = (screen, term) => screenHits(screen, [], [term]).length > 0;
  assert.ok(found("用 户 张 伟 已 登录", "张伟"));
  assert.ok(found("担当 者 : 田中 太郎", "田中太郎"));
  assert.ok(found("サト ウ ケン ジ", "サトウ ケンジ"), "a space of the term's own counts for nothing either");
  assert.ok(found("腾讯 QQ 设置", "腾讯QQ"));
  assert.ok(found("이 서 연 님", "이서연"));
  assert.ok(found("ผู ้ ใช ้ ส ม ชา ย", "สมชาย"));
  assert.ok(!found("张\n伟", "张伟"), "two lines are two texts");
  assert.ok(!found("New port folio", "newport"), "words of an alphabet stay apart");

  const [name] = termsOf({ username: "lw", home: "/", full: "李伟", computers: [], email: "", mac: false });
  assert.strictEqual(name.text, "李伟", "two characters are a whole name");
  assert.deepStrictEqual(screenHits("user 李 伟 admin", [name]).map((h) => h.key), ["id:李伟"]);
});

test("a name is found where text recognition took its letters for others", () => {
  const found = (screen, term) => screenHits(screen, [], [term]).length > 0;
  const owner = (full) => termsOf({ username: "zz", home: "/", full, computers: [], email: "", mac: false });
  assert.ok(found("Owner: Tapac Koc", "Тарас Кос"));
  assert.ok(found("Ірина Com", "Ірина Сом"));
  assert.ok(found("Owner: Тест Асте", "Acme"));
  assert.ok(found("Owner: loana Brătianu", "Ioana Brătianu"));
  assert.ok(found("Owner: L'uboš Hl'adík", "Ľuboš Hľadík"));
  assert.ok(found("Owner: Jorgen Odegard", "Jørgen Ødegård"));
  assert.ok(found("프로젝트 69000\nX= Falcon", "프로젝트 Falcon"), "each word of it in a reading of its own");
  assert.ok(!found("프로젝트 69000", "프로젝트 Falcon"));
  assert.ok(!found("open example.com to detect it", "Сом"), "a short name isn't looked for in its lookalikes");
  assert.ok(!found("protect", "Тест"), "nor any inside a word");
  assert.ok(!found("Taras", "Тарас"));
  assert.ok(screenHits("Owner: Jurgen Muller", owner("Jürgen Müller")).some((h) => h.key === "id:jürgen müller"));
  assert.deepStrictEqual(screenHits("the rosette", owner("Rosé")), [], "the recorder's own name counts as a word");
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
