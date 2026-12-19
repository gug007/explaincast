const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { parseVoice, narratorOf } = require("../skills/explaincast/scripts/lib/voice");
const { MODELS, findModel, current, voiceFor, cloudLanguage, localDate } = require("../skills/explaincast/scripts/lib/models");
const local = require("../skills/explaincast/scripts/lib/local");
const openai = require("../skills/explaincast/scripts/lib/openai");

const BEFORE = "2026-12-10";
const RETIRED = "2027-01-06";
const said = (setting, today = BEFORE) => {
  const { engine, voice } = parseVoice(setting, today);
  return [engine.name, engine.model, voice];
};

test("the voice settings from before the choice of model mean what they always did", () => {
  assert.deepStrictEqual(said("local"), ["local", "kokoro-82m", "af_heart"]);
  assert.deepStrictEqual(said("local/af_heart"), ["local", "kokoro-82m", "af_heart"]);
  assert.deepStrictEqual(said("openai"), ["openai", "gpt-4o-mini-tts", "marin"]);
  assert.deepStrictEqual(said("openai/marin"), ["openai", "gpt-4o-mini-tts", "marin"]);
  assert.deepStrictEqual(said("cloud/cedar"), ["openai", "gpt-4o-mini-tts", "cedar"]);
  assert.deepStrictEqual(said("bm_george"), ["local", "kokoro-82m", "bm_george"]);
  assert.deepStrictEqual(said("cedar"), ["openai", "gpt-4o-mini-tts", "cedar"]);
  assert.strictEqual(parseVoice("openai/marin", BEFORE).engine, openai);
  assert.strictEqual(parseVoice("local", BEFORE).engine, local);
});

test("a provider's model and voice name the engine for that model", () => {
  assert.deepStrictEqual(said("openai:gpt-4o-mini-tts/cedar"), ["openai", "gpt-4o-mini-tts", "cedar"]);
  assert.deepStrictEqual(said("openai:tts-1-hd/nova"), ["openai", "tts-1-hd", "nova"]);
  assert.deepStrictEqual(said("openai:tts-1/onyx"), ["openai", "tts-1", "onyx"]);
  assert.deepStrictEqual(said("openai:gpt-realtime-2.1-mini/cedar"), ["openai", "gpt-realtime-2.1-mini", "cedar"]);
  assert.deepStrictEqual(said("openai:gpt-realtime-2.1/verse"), ["openai", "gpt-realtime-2.1", "verse"]);
  assert.deepStrictEqual(said("google:gemini-3.8-flash-tts/Kore"), ["google", "gemini-3.8-flash-tts", "Kore"]);
  assert.deepStrictEqual(said("google:gemini-3.8-flash-lite-tts/Puck"), ["google", "gemini-3.8-flash-lite-tts", "Puck"]);
  assert.deepStrictEqual(said("google:gemini-3.1-flash-tts-preview/Sulafat"), ["google", "gemini-3.1-flash-tts-preview", "Sulafat"]);
  assert.deepStrictEqual(said("google:google-chirp3-hd/en-US-Chirp3-HD-Kore"), ["google", "google-chirp3-hd", "en-US-Chirp3-HD-Kore"]);
  assert.deepStrictEqual(said("google:google-studio/en-US-Studio-O"), ["google", "google-studio", "en-US-Studio-O"]);
  assert.deepStrictEqual(said("google:google-neural2/de-DE-Neural2-B"), ["google", "google-neural2", "de-DE-Neural2-B"]);
  assert.deepStrictEqual(said("google:google-wavenet/cmn-CN-Wavenet-A"), ["google", "google-wavenet", "cmn-CN-Wavenet-A"]);
  assert.deepStrictEqual(said("google:google-standard/en-GB-Standard-B"), ["google", "google-standard", "en-GB-Standard-B"]);
  assert.deepStrictEqual(said("google:google-chirp-hd/en-US-Chirp-HD-D"), ["google", "google-chirp-hd", "en-US-Chirp-HD-D"]);
  assert.deepStrictEqual(said("google:google-polyglot/en-US-Polyglot-1"), ["google", "google-polyglot", "en-US-Polyglot-1"]);
  assert.deepStrictEqual(said("google:gemini-3.8-flash-tts"), ["google", "gemini-3.8-flash-tts", "Kore"]);
  assert.deepStrictEqual(said("google"), ["google", "gemini-3.8-flash-tts", "Kore"]);
  assert.deepStrictEqual(said("google/Charon"), ["google", "gemini-3.8-flash-tts", "Charon"]);
  assert.strictEqual(parseVoice("openai:gpt-4o-mini-tts/marin", BEFORE).engine, openai, "one engine for the model however it is named");
  assert.strictEqual(parseVoice("google:gemini-3.8-flash-tts/Kore", BEFORE).engine, parseVoice("google/Puck", BEFORE).engine);
});

test("a voice the model doesn't have falls back to the model's own", () => {
  assert.deepStrictEqual(said("openai:gpt-realtime-2.1/fable"), ["openai", "gpt-realtime-2.1", "marin"]);
  assert.deepStrictEqual(said("openai:tts-1/marin"), ["openai", "tts-1", "alloy"]);
  assert.deepStrictEqual(said("google:gemini-3.8-flash-tts/kore"), ["google", "gemini-3.8-flash-tts", "Kore"]);
  assert.deepStrictEqual(said("google:gemini-3.8-flash-tts/en-US-Chirp3-HD-Puck"), ["google", "gemini-3.8-flash-tts", "Puck"]);
  assert.deepStrictEqual(said("google:gemini-3.8-flash-tts/nobody"), ["google", "gemini-3.8-flash-tts", "Kore"]);
  assert.deepStrictEqual(said("google:google-chirp3-hd/Puck"), ["google", "google-chirp3-hd", "en-US-Chirp3-HD-Puck"]);
  assert.deepStrictEqual(said("google:google-chirp3-hd/de-DE-Neural2-B"), ["google", "google-chirp3-hd", "de-DE-Chirp3-HD-Kore"]);
  assert.deepStrictEqual(said("google:google-neural2/de-DE-Wavenet-B"), ["google", "google-neural2", "de-DE-Neural2-F"]);
  assert.deepStrictEqual(said("google:google-studio/Kore"), ["google", "google-studio", "en-US-Studio-O"]);
  assert.deepStrictEqual(said("google:google-polyglot"), ["google", "google-polyglot", "en-US-Polyglot-1"]);
});

test("an unknown provider, model or shape says what a voice setting is", () => {
  assert.throws(() => parseVoice("azure:neural/x", BEFORE), /"openai" or "google" before the colon \(got "azure:neural\/x"\)/);
  assert.throws(() => parseVoice("openai:gpt-9-tts/marin", BEFORE), /openai has no speech model "gpt-9-tts"; its models are gpt-4o-mini-tts, tts-1-hd, tts-1, gpt-realtime-2.1-mini, gpt-realtime-2.1/);
  assert.throws(() => parseVoice("openai:gemini-3.8-flash-tts/Kore", BEFORE), /gemini-3\.8-flash-tts is google's, as in "google:gemini-3\.8-flash-tts\/Kore"/);
  assert.throws(() => parseVoice("google:", BEFORE), /google has no speech model ""/);
  assert.throws(() => parseVoice("google:google-neural2/a/b", BEFORE), /"voice" is "local", "openai".*got "google:google-neural2\/a\/b"/);
  assert.throws(() => parseVoice("elsewhere/cedar", BEFORE), /"voice" is "local", "openai"/);
});

test("OpenAI's speech endpoint models mean gpt-realtime-2.1-mini from the day they stop working", () => {
  const day = (d) => [said("openai", d), said("openai/cedar", d), said("cedar", d), said("openai:tts-1/fable", d), said("openai:tts-1-hd/alloy", d), said("openai:gpt-4o-mini-tts/nova", d)];
  assert.deepStrictEqual(day("2027-01-05"), [
    ["openai", "gpt-4o-mini-tts", "marin"],
    ["openai", "gpt-4o-mini-tts", "cedar"],
    ["openai", "gpt-4o-mini-tts", "cedar"],
    ["openai", "tts-1", "fable"],
    ["openai", "tts-1-hd", "alloy"],
    ["openai", "gpt-4o-mini-tts", "nova"],
  ]);
  for (const d of [RETIRED, "2027-03-01"]) {
    assert.deepStrictEqual(day(d), [
      ["openai", "gpt-realtime-2.1-mini", "marin"],
      ["openai", "gpt-realtime-2.1-mini", "cedar"],
      ["openai", "gpt-realtime-2.1-mini", "cedar"],
      ["openai", "gpt-realtime-2.1-mini", "marin"],
      ["openai", "gpt-realtime-2.1-mini", "alloy"],
      ["openai", "gpt-realtime-2.1-mini", "marin"],
    ]);
  }
  assert.strictEqual(current(findModel("gpt-realtime-2.1"), "2030-01-01").id, "gpt-realtime-2.1");
  assert.match(localDate(new Date(2027, 0, 6, 0, 30)), /^2027-01-06$/);
});

test("every model's engine has its own stamp, its concurrency and its key", () => {
  const engine = (id) => parseVoice(`${findModel(id).provider}:${id}`, BEFORE).engine;
  const shape = (id) => {
    const e = engine(id);
    return [e.model, e.key, e.jobs, e.styled, e.respeaks];
  };
  assert.deepStrictEqual(shape("gpt-4o-mini-tts"), ["gpt-4o-mini-tts", "openai", 4, true, true]);
  assert.deepStrictEqual(shape("tts-1"), ["tts-1", "openai", 4, false, true]);
  assert.deepStrictEqual(shape("gpt-realtime-2.1"), ["gpt-realtime-2.1", "openai", 2, true, true]);
  assert.deepStrictEqual(shape("gemini-3.8-flash-tts"), ["gemini-3.8-flash-tts", "gemini", 3, true, true]);
  assert.deepStrictEqual(shape("google-neural2"), ["google-neural2", "google-cloud", 4, false, false]);
  const models = new Set(MODELS.map((m) => engine(m.id).model));
  assert.strictEqual(models.size, MODELS.length);
});

test("a video's clips name their narrator by model, whichever model it was", (t) => {
  const audioDir = fs.mkdtempSync(path.join(os.tmpdir(), "explaincast-narrators-"));
  t.after(() => fs.rmSync(audioDir, { recursive: true, force: true }));
  const stamped = (head, today = BEFORE) => {
    fs.writeFileSync(path.join(audioDir, "intro.txt"), `${head}\nplain\nHello.`);
    const { engine, voice, kept } = narratorOf({ audioDir, env: {}, settings: {}, today });
    return [engine.model, voice, !!kept];
  };
  assert.deepStrictEqual(stamped("gpt-4o-mini-tts/marin"), ["gpt-4o-mini-tts", "marin", true]);
  assert.deepStrictEqual(stamped("kokoro-82m/af_heart"), ["kokoro-82m", "af_heart", false]);
  assert.deepStrictEqual(stamped("gemini-3.8-flash-tts/Kore@1.1"), ["gemini-3.8-flash-tts", "Kore", true]);
  assert.deepStrictEqual(stamped("google-chirp3-hd/en-US-Chirp3-HD-Kore"), ["google-chirp3-hd", "en-US-Chirp3-HD-Kore", true]);
  assert.deepStrictEqual(stamped("gpt-realtime-2.1-mini/cedar"), ["gpt-realtime-2.1-mini", "cedar", true]);
  assert.deepStrictEqual(stamped("gpt-4o-mini-tts/marin", RETIRED), ["gpt-4o-mini-tts", "marin", true], "a stopped model's clips stay usable");
  assert.deepStrictEqual(stamped("someone-else/x"), ["kokoro-82m", "af_heart", false]);
  const settings = { voice: "google:gemini-3.8-flash-tts/Kore" };
  fs.writeFileSync(path.join(audioDir, "intro.txt"), "gemini-3.8-flash-tts/Kore\nplain\nHello.");
  assert.deepStrictEqual([narratorOf({ audioDir, env: {}, settings, today: BEFORE })].map((n) => [n.engine.model, !!n.kept]), [["gemini-3.8-flash-tts", false]]);
  const switched = narratorOf({ audioDir, env: {}, settings: { voice: "google:gemini-3.8-flash-lite-tts/Kore" }, today: BEFORE });
  assert.deepStrictEqual([switched.engine.model, !!switched.kept], ["gemini-3.8-flash-tts", true], "another model would re-speak every line");
});

test("a Cloud voice's language is the first two parts of its name", () => {
  assert.strictEqual(cloudLanguage("en-US-Chirp3-HD-Kore"), "en-US");
  assert.strictEqual(cloudLanguage("cmn-CN-Wavenet-A"), "cmn-CN");
  assert.strictEqual(cloudLanguage("Kore"), null);
  assert.strictEqual(voiceFor(findModel("google-wavenet"), "ja-JP-Neural2-B"), "ja-JP-Wavenet-F");
});
