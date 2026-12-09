const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const apple = require("../skills/explaincast/scripts/lib/apple");
const { narratorOf } = require("../skills/explaincast/scripts/lib/voice");

const MILENA = { id: "com.apple.voice.compact.ru-RU.Milena", name: "Milena", language: "ru-RU", quality: 1 };
const MILENA_ENHANCED = { id: "com.apple.voice.enhanced.ru-RU.Milena", name: "Milena", language: "ru-RU", quality: 2 };
const KATYA_PREMIUM = { id: "com.apple.voice.premium.ru-RU.Katya", name: "Katya", language: "ru-RU", quality: 3 };

test("macOS's best voice for the language speaks: Premium, then Enhanced, then built-in", () => {
  assert.strictEqual(apple.choose([MILENA], "ru").id, MILENA.id);
  assert.strictEqual(apple.choose([MILENA, MILENA_ENHANCED], "ru").id, MILENA_ENHANCED.id);
  assert.strictEqual(apple.choose([MILENA, KATYA_PREMIUM, MILENA_ENHANCED], "ru").id, KATYA_PREMIUM.id);
  assert.strictEqual(apple.choose([MILENA, KATYA_PREMIUM, MILENA_ENHANCED], "ru", "milena").id, MILENA_ENHANCED.id, "a named voice, at its best");
  assert.throws(() => apple.choose([], "uk"), /no voice for "uk"[\s\S]*Manage Voices[\s\S]*"voice": "openai"/);
  assert.throws(() => apple.choose([MILENA], "ru", "Yuri"), /no voice "Yuri" for "ru"; it has Milena/);
});

test("a built-in voice comes with how to get a better one", () => {
  assert.match(apple.better(MILENA), /Milena is macOS's built-in ru-RU voice; its Enhanced or Premium version sounds better[\s\S]*Manage Voices/);
  assert.strictEqual(apple.better(MILENA_ENHANCED), null);
});

const who = (opts) => {
  const { engine, voice, kept } = narratorOf({ env: {}, settings: {}, ...opts });
  return [engine.name, voice, !!kept];
};

test("the local voice hands a narration in another language to macOS's voice, and keeps English", () => {
  assert.deepStrictEqual(who({ language: "ru" }), ["apple", null, false]);
  assert.deepStrictEqual(who({ voice: "local", language: "uk" }), ["apple", null, false]);
  assert.deepStrictEqual(who({ language: "en" }), ["local", "af_heart", false]);
  assert.deepStrictEqual(who({ language: null }), ["local", "af_heart", false]);
  assert.deepStrictEqual(who({ settings: { voice: "openai/marin" }, language: "ru" }), ["openai", "marin", false], "the cloud voice when it is the one set");
  assert.deepStrictEqual(who({ voice: "apple/Milena", language: "ru" }), ["apple", "Milena", false]);
});

test("a video voiced by macOS keeps the voice its clips were spoken with", (t) => {
  const audioDir = fs.mkdtempSync(path.join(os.tmpdir(), "explaincast-apple-"));
  t.after(() => fs.rmSync(audioDir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(audioDir, "a.txt"), `apple-speech/${MILENA.id}\n\nПривет.`);
  assert.deepStrictEqual(who({ audioDir, language: "ru" }), ["apple", MILENA.id, false]);
  assert.deepStrictEqual(who({ audioDir, voice: "local", language: "ru" }), ["apple", MILENA.id, false]);
  assert.deepStrictEqual(who({ audioDir, language: "ru", respeak: true }), ["apple", null, false], "--respeak lets the clips' voice go");
});
