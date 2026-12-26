const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { stopNote } = require("../skills/explaincast/scripts/lib/stopping");
const { makeVoice } = require("../skills/explaincast/scripts/lib/voice");
const { wav } = require("../skills/explaincast/scripts/lib/local");

const BEFORE = "2026-12-26";
const STOPS = "2027-01-06";
const LINE = { id: "a", text: "Save it now." };

function voiced(t, head) {
  const audioDir = fs.mkdtempSync(path.join(os.tmpdir(), "explaincast-stops-"));
  t.after(() => fs.rmSync(audioDir, { recursive: true, force: true }));
  t.mock.method(console, "log", () => {});
  fs.writeFileSync(path.join(audioDir, "a.wav"), wav(new Float32Array(12000)));
  fs.writeFileSync(path.join(audioDir, "a.txt"), `${head}\nplain\n${LINE.text}`);
  fs.writeFileSync(path.join(audioDir, "a.words.json"), JSON.stringify([{ word: "Save", start: 0, end: 0.1 }, { word: "it", start: 0.1, end: 0.2 }, { word: "now", start: 0.2, end: 0.3 }]));
  return audioDir;
}

test("a video that names no voice is told a changed line will stop the run, and it does", async (t) => {
  const audioDir = voiced(t, "gpt-4o-mini-tts/marin");
  const video = { audioDir, env: {}, settings: { voice: "openai/marin" } };
  const note = stopNote({ ...video, today: BEFORE });
  assert.match(note, /^voice stops: OpenAI turns gpt-4o-mini-tts off on 2027-01-06, in 11 days\n/);
  assert.match(note, /a changed line stops the run, and --respeak, the way on, pays to voice every line again with gpt-realtime-2\.1-mini\. Make any change to it before then/);
  assert.match(note, /in a new video: "voice": "openai:gpt-realtime-2\.1-mini\/marin"$/);

  const later = makeVoice({ ...video, style: "plain", today: STOPS });
  assert.strictEqual((await later.prepare([LINE]))[0].ms, 500, "an unchanged line keeps its clip");
  await assert.rejects(later.prepare([{ ...LINE, text: "Save it later." }]), /stopped working on 2027-01-06[\s\S]*--respeak/);
});

test("a video that names the voice is told every line will be voiced again, and how to keep its clips", async (t) => {
  const audioDir = voiced(t, "gpt-4o-mini-tts/marin");
  const video = { audioDir, env: {}, settings: {} };
  const note = stopNote({ ...video, voice: "openai", today: BEFORE });
  assert.match(note, /its next run pays to voice every line again with gpt-realtime-2\.1-mini and records again, even if no line changed, and --mux-only stops\. Take "voice" out of video\.json/);

  const later = makeVoice({ ...video, voice: "openai", style: "plain", today: STOPS });
  assert.strictEqual(later.narrator.model, "gpt-realtime-2.1-mini");
  await assert.rejects(later.prepare([LINE], { cachedOnly: true }), /a re-cut never speaks/);
  const without = makeVoice({ ...video, style: "plain", today: STOPS });
  assert.strictEqual((await without.prepare([LINE]))[0].ms, 500, "without \"voice\" the clips are kept");
});

test("a user whose own voice is the local one is not told that voicing again costs money", (t) => {
  const note = stopNote({ audioDir: voiced(t, "tts-1/nova"), env: {}, settings: {}, today: BEFORE });
  assert.match(note, /turns tts-1 off[\s\S]*--respeak, the way on, voices every line again with the local voice/);
  assert.doesNotMatch(note, /pays/);
  assert.match(note, /"openai:gpt-realtime-2\.1-mini\/marin"$/, "nova is not one of the new model's voices");
});

test("the days are counted down, and nothing is said from the day it stops or for a voice that stays", (t) => {
  const audioDir = voiced(t, "gpt-4o-mini-tts/marin");
  const on = (today, voice) => stopNote({ audioDir, voice, env: {}, settings: {}, today });
  assert.match(on("2027-01-05"), /in 1 day\n/);
  assert.strictEqual(on(STOPS), null);
  for (const voice of ["local", "openai:gpt-realtime-2.1/cedar", "google"]) assert.strictEqual(on(BEFORE, voice), null);
});
