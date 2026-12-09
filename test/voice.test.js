const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { makeVoice, narratorOf, namesIn, speaker, mapLimit } = require("../skills/explaincast/scripts/lib/voice");
const { userSettings } = require("../skills/explaincast/scripts/lib/settings");
const { post } = require("../skills/explaincast/scripts/lib/openai");
const { wav } = require("../skills/explaincast/scripts/lib/local");

const tick = (ms) => new Promise((r) => setTimeout(r, ms));

test("mapLimit keeps the items' order and runs no more than its limit at once", async () => {
  let running = 0;
  let most = 0;
  const out = await mapLimit([30, 5, 20, 1, 10, 2], 3, async (ms, i) => {
    most = Math.max(most, ++running);
    await tick(ms);
    running--;
    return i;
  });
  assert.deepStrictEqual(out, [0, 1, 2, 3, 4, 5]);
  assert.strictEqual(most, 3);
});

test("after a failure mapLimit starts nothing new, lets the running items finish, then throws the first error", async () => {
  const started = [];
  const finished = [];
  await assert.rejects(
    mapLimit(["slow", "boom", "c", "d"], 2, async (x) => {
      started.push(x);
      await tick(x === "slow" ? 40 : 5);
      if (x === "boom") throw new Error("boom");
      finished.push(x);
    }),
    /boom/,
  );
  assert.deepStrictEqual(started, ["slow", "boom"]);
  assert.deepStrictEqual(finished, ["slow"]);
});

test("mapLimit over nothing is nothing", async () => {
  assert.deepStrictEqual(await mapLimit([], 4, async () => 1), []);
});

function stubFetch(replies) {
  const real = global.fetch;
  const calls = [];
  global.fetch = async (url) => {
    calls.push(url);
    const [status, body, headers] = replies.shift();
    return new Response(body, { status, headers });
  };
  return { calls, restore: () => (global.fetch = real) };
}

test("post tries a rate-limited call again and returns the reply that follows", async (t) => {
  const f = stubFetch([[429, '{"error":{"code":"rate_limit_exceeded"}}', { "retry-after": "0" }], [200, "ok"]]);
  t.after(f.restore);
  t.mock.method(console, "log", () => {});
  const res = await post("https://api.test/x", {}, "tts a", { waitMs: () => 0 });
  assert.strictEqual(res.status, 200);
  assert.strictEqual(f.calls.length, 2);
});

test("post returns an account out of credit at once, with its body still readable", async (t) => {
  const f = stubFetch([[429, '{"error":{"code":"insufficient_quota"}}']]);
  t.after(f.restore);
  const res = await post("https://api.test/x", {}, "tts a", { waitMs: () => 0 });
  assert.strictEqual(res.status, 429);
  assert.strictEqual(f.calls.length, 1);
  assert.match(await res.text(), /insufficient_quota/);
});

test("post gives up after three tries and returns the last reply", async (t) => {
  const f = stubFetch([[503, "busy"], [503, "busy"], [503, "still busy"]]);
  t.after(f.restore);
  t.mock.method(console, "log", () => {});
  const res = await post("https://api.test/x", {}, "tts a", { waitMs: () => 0 });
  assert.strictEqual(await res.text(), "still busy");
  assert.strictEqual(f.calls.length, 3);
});

function tmpVoice(t) {
  const audioDir = fs.mkdtempSync(path.join(os.tmpdir(), "explaincast-voice-"));
  t.after(() => fs.rmSync(audioDir, { recursive: true, force: true }));
  return makeVoice({ audioDir, voice: "marin", style: "plain" });
}

test("a dry run estimates every unspoken line, in the narration's order", async (t) => {
  const lines = await tmpVoice(t).prepare(
    [
      { id: "title", text: "One two three four." },
      { id: "pause", ms: 1200 },
      { id: "first", text: "One two." },
    ],
    { dry: true },
  );
  assert.deepStrictEqual(lines.map((l) => [l.id, l.ms, !!l.silent]), [
    ["title", 4 * 370 + 500, false],
    ["pause", 1200, true],
    ["first", 2 * 370 + 500, false],
  ]);
});

test("two lines with one id stop the run before anything is voiced", async (t) => {
  await assert.rejects(
    tmpVoice(t).prepare([{ id: "a", text: "One." }, { id: "a", text: "Two." }], { dry: true }),
    /"a" is used twice/,
  );
});

const who = (opts) => {
  const { engine, voice, kept } = narratorOf({ env: {}, settings: {}, ...opts });
  return [engine.name, voice, !!kept];
};

test("a video with no voice named is spoken by the local voice, or by EXPLAINCAST_VOICE", () => {
  assert.deepStrictEqual(who(), ["local", "af_heart", false]);
  assert.deepStrictEqual(who({ env: { EXPLAINCAST_VOICE: "openai" } }), ["openai", "marin", false]);
  assert.deepStrictEqual(who({ voice: "local", env: { EXPLAINCAST_VOICE: "openai" } }), ["local", "af_heart", false]);
});

test("the user's settings.json picks the narrator over EXPLAINCAST_VOICE, and video.json over both", () => {
  const openaiEnv = { EXPLAINCAST_VOICE: "openai" };
  assert.deepStrictEqual(who({ settings: { voice: "openai/cedar" } }), ["openai", "cedar", false]);
  assert.deepStrictEqual(who({ settings: { voice: "local/bm_george" }, env: openaiEnv }), ["local", "bm_george", false]);
  assert.deepStrictEqual(who({ settings: { style: "calm" }, env: openaiEnv }), ["openai", "marin", false]);
  assert.deepStrictEqual(who({ voice: "local", settings: { voice: "openai" } }), ["local", "af_heart", false]);
});

test("settings.json is read when it exists and must be JSON", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "explaincast-settings-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, "settings.json");
  assert.deepStrictEqual(userSettings(file), {});
  fs.writeFileSync(file, JSON.stringify({ voice: "openai/marin" }));
  assert.deepStrictEqual(userSettings(file), { voice: "openai/marin" });
  fs.writeFileSync(file, "null");
  assert.deepStrictEqual(userSettings(file), {});
  fs.writeFileSync(file, "{ voice: openai }");
  assert.throws(() => userSettings(file), /settings\.json isn't JSON/);
});

test("voice names an engine, one of its voices, or both", () => {
  assert.deepStrictEqual(who({ voice: "openai" }), ["openai", "marin", false]);
  assert.deepStrictEqual(who({ voice: "cloud" }), ["openai", "marin", false]);
  assert.deepStrictEqual(who({ voice: "cedar" }), ["openai", "cedar", false]);
  assert.deepStrictEqual(who({ voice: "bm_george" }), ["local", "bm_george", false]);
  assert.deepStrictEqual(who({ voice: "openai/cedar" }), ["openai", "cedar", false]);
  assert.deepStrictEqual(who({ voice: "local/am_michael" }), ["local", "am_michael", false]);
  assert.throws(() => who({ voice: "elsewhere/cedar" }), /"voice" is "local", "openai"/);
  assert.throws(() => who({ voice: "openai/cedar/fast" }), /got "openai\/cedar\/fast"/);
});

test("a video already voiced keeps its narrator until video.json names one or --respeak starts over", (t) => {
  const audioDir = fs.mkdtempSync(path.join(os.tmpdir(), "explaincast-voice-"));
  t.after(() => fs.rmSync(audioDir, { recursive: true, force: true }));
  assert.deepStrictEqual(who({ audioDir }), ["local", "af_heart", false]);
  fs.writeFileSync(path.join(audioDir, "intro.txt"), "gpt-4o-mini-tts/cedar@1.1\nplain\nHello.");
  assert.deepStrictEqual(who({ audioDir }), ["openai", "cedar", true]);
  assert.deepStrictEqual(who({ audioDir, respeak: true }), ["local", "af_heart", false]);
  assert.deepStrictEqual(who({ audioDir, voice: "local" }), ["local", "af_heart", false]);
  fs.writeFileSync(path.join(audioDir, "intro.txt"), "kokoro-82m/am_michael\n\nHello.");
  assert.deepStrictEqual(who({ audioDir, env: { EXPLAINCAST_VOICE: "openai" } }), ["local", "am_michael", true]);
  fs.writeFileSync(path.join(audioDir, "intro.txt"), "kokoro-82m/af_heart\n\nHello.");
  assert.deepStrictEqual(who({ audioDir }), ["local", "af_heart", false]);
});

test("the local voice stops at a line it cannot say, before anything is voiced", async (t) => {
  const audioDir = fs.mkdtempSync(path.join(os.tmpdir(), "explaincast-voice-"));
  t.after(() => fs.rmSync(audioDir, { recursive: true, force: true }));
  const voice = makeVoice({ audioDir, env: {}, settings: {} });
  assert.deepStrictEqual(voice.narrator, { engine: "local", voice: "af_heart", kept: false });
  await assert.rejects(voice.prepare([{ id: "a", text: "Open the café menu." }, { id: "b", text: "Всё готово." }], { dry: true }), /line "b": the local voice speaks English only/);
  const lines = await voice.prepare([{ id: "a", text: "Open the café menu." }], { dry: true });
  assert.strictEqual(lines[0].ms, 4 * 370 + 500);
});

// OpenAI as the cloud voice sees it, for one test: a speech call answers with
// a clip, a transcription call with `heard`. Returns the clips' folder and
// every call made ({ url, auth, body, prompt }).
function cloudVoice(t, heard) {
  const audioDir = fs.mkdtempSync(path.join(os.tmpdir(), "explaincast-voice-"));
  const real = { fetch: global.fetch, key: process.env.OPENAI_API_KEY };
  t.after(() => {
    fs.rmSync(audioDir, { recursive: true, force: true });
    global.fetch = real.fetch;
    if (real.key == null) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = real.key;
  });
  t.mock.method(console, "log", () => {});
  process.env.OPENAI_API_KEY = "sk-test";
  const calls = [];
  global.fetch = async (url, init) => {
    const form = init.body instanceof FormData;
    calls.push({ url, auth: init.headers.Authorization, body: typeof init.body === "string" ? JSON.parse(init.body) : null, ...(form && { prompt: init.body.get("prompt"), language: init.body.get("language") }) });
    return url.endsWith("/speech") ? new Response(wav(new Float32Array(12000).fill(0.1))) : new Response(JSON.stringify({ words: heard }));
  };
  return { audioDir, calls };
}

test("the cloud voice speaks a line through OpenAI once, and keeps its clip, stamp and words", async (t) => {
  const heard = [{ word: "Save", start: 0, end: 0.2 }, { word: "it", start: 0.2, end: 0.3 }, { word: "now.", start: 0.3, end: 0.5 }];
  const { audioDir, calls } = cloudVoice(t, heard);
  const narration = [{ id: "a", text: "Save *it* now." }];
  const voice = makeVoice({ audioDir, voice: "openai", style: "plain", env: {} });
  assert.deepStrictEqual(voice.narrator, { engine: "openai", voice: "marin", kept: false });
  const [line] = await voice.prepare(narration);
  assert.deepStrictEqual([line.ms, line.words], [500, heard]);
  assert.deepStrictEqual(calls.map((c) => c.url), ["https://api.openai.com/v1/audio/speech", "https://api.openai.com/v1/audio/transcriptions"]);
  assert.deepStrictEqual(calls[0], { url: calls[0].url, auth: "Bearer sk-test", body: { model: "gpt-4o-mini-tts", voice: "marin", input: "Save it now.", instructions: "plain", response_format: "wav" } });
  assert.strictEqual(fs.readFileSync(path.join(audioDir, "a.txt"), "utf8"), "gpt-4o-mini-tts/marin\nplain\nSave it now.");
  await makeVoice({ audioDir, style: "plain", env: {}, settings: {} }).prepare(narration);
  assert.strictEqual(calls.length, 2);
});

test("the transcriber is given the line's names, as written", () => {
  const text = "Claude reads it. Then ask Claude's agent in lpm to open tmp.txt with Auth0 and the *Save* button, so I'm sure.";
  assert.strictEqual(namesIn(text, { lpm: "l p m", nginx: "engine x" }), "Claude, tmp.txt, Auth0, Save, lpm");
  assert.strictEqual(namesIn("Open the menu."), "");
  assert.strictEqual(namesIn("Ask Codex: Then check GPT-5 and iOS."), "Codex, GPT-5, iOS");
});

test("a word said as pronounce asks, and written as written, is no reason to speak a line again", async (t) => {
  const heard = ["Open", "LPM", "and", "ask", "Claude."].map((word, i) => ({ word, start: i * 0.2, end: i * 0.2 + 0.15 }));
  const { audioDir, calls } = cloudVoice(t, heard);
  const voice = makeVoice({ audioDir, voice: "openai", style: "plain", env: {}, pronounce: { lpm: "l p m" } });
  const [line] = await voice.prepare([{ id: "a", text: "Open lpm and ask Claude." }]);
  assert.deepStrictEqual(line.words, heard);
  assert.strictEqual(calls.length, 2, "spoken once");
  assert.strictEqual(calls[1].prompt, "Claude, lpm");
});

test("the transcriber is told the video's language", async (t) => {
  const heard = [{ word: "Натисніть", start: 0, end: 0.4 }, { word: "Зберегти.", start: 0.4, end: 0.9 }];
  const { audioDir, calls } = cloudVoice(t, heard);
  await makeVoice({ audioDir, voice: "openai", style: "plain", env: {}, language: "uk" }).prepare([{ id: "a", text: "Натисніть Зберегти." }]);
  assert.strictEqual(calls[1].language, "uk");
});

test("a video with no language sends the transcriber none, as before", async (t) => {
  const { audioDir, calls } = cloudVoice(t, [{ word: "Save.", start: 0, end: 0.3 }]);
  await makeVoice({ audioDir, voice: "openai", style: "plain", env: {} }).prepare([{ id: "a", text: "Save." }]);
  assert.strictEqual(calls[1].language, null);
});

test("--respeak speaks again a line whose text is unchanged, and a re-cut still never speaks", async (t) => {
  const heard = [{ word: "Save", start: 0, end: 0.2 }, { word: "it.", start: 0.2, end: 0.4 }];
  const { audioDir, calls } = cloudVoice(t, heard);
  const narration = [{ id: "a", text: "Save it." }];
  const voice = (opts) => makeVoice({ audioDir, voice: "openai", style: "plain", env: {}, ...opts });
  await voice().prepare(narration);
  assert.strictEqual(calls.length, 2);
  await voice().prepare(narration);
  assert.strictEqual(calls.length, 2, "an unchanged line keeps its clip");
  await voice({ respeak: true }).prepare(narration, { cachedOnly: true });
  assert.strictEqual(calls.length, 2, "a re-cut never speaks");
  await voice({ respeak: true }).prepare(narration);
  assert.deepStrictEqual(calls.slice(2).map((c) => c.url.split("/").at(-1)), ["speech", "transcriptions"]);
});

test("pronounce matches a whole word in any script, and only a whole word", () => {
  const say = speaker({ замок: "за́мок", мука: "му́ка", nginx: "engine x", "C++": "C plus plus" });
  assert.strictEqual(say("Открой замок, потом *мука*."), "Открой за́мок, потом му́ка.");
  assert.strictEqual(say("Замочек и замоки не трогаем, мукой тоже."), "Замочек и замоки не трогаем, мукой тоже.");
  assert.strictEqual(say("Run nginx's config, not nginxy."), "Run engine x's config, not nginxy.");
  assert.strictEqual(say("Write C++ code."), "Write C plus plus code.");
  assert.strictEqual(namesIn("Откройте замок.", { замок: "за́мок" }), "замок");
});

test("a hide term in a line or in the style stops the cloud voice before anything is sent", async (t) => {
  const { audioDir, calls } = cloudVoice(t, []);
  const voice = (opts) => makeVoice({ audioDir, voice: "openai", style: "plain", env: {}, hide: ["Иванов", "Acme Cloud"], ...opts });
  await assert.rejects(voice().prepare([{ id: "a", text: "Позвоните Иванову завтра." }]), /nothing was sent to OpenAI[\s\S]*line "a": "Иванов"/);
  await assert.rejects(voice({ style: "Sound like Acme Cloud's own presenter." }).prepare([{ id: "a", text: "Open it." }]), /the voice's style: "Acme Cloud"/);
  await assert.rejects(voice({ pronounce: { ACME: "acme cloud" } }).prepare([{ id: "a", text: "Open ACME now." }]), /line "a": "Acme Cloud"/);
  assert.strictEqual(calls.length, 0);
  await voice().prepare([{ id: "a", text: "Позвоните Иванову завтра." }], { dry: true });
});

test("the cloud voice says how many lines go to OpenAI", async (t) => {
  const heard = [{ word: "Save", start: 0, end: 0.2 }, { word: "it.", start: 0.2, end: 0.4 }];
  const { audioDir } = cloudVoice(t, heard);
  const voice = () => makeVoice({ audioDir, voice: "openai", style: "plain", env: {} });
  await voice().prepare([{ id: "a", text: "Save it." }]);
  const said = () => console.log.mock.calls.map((c) => String(c.arguments[0])).filter((l) => / go there /.test(l));
  assert.deepStrictEqual(said(), ["OpenAI: 1 line(s) go there to be voiced and transcribed, each with the voice's style"]);
  await voice().prepare([{ id: "a", text: "Save it." }, { id: "b", text: "Save it." }]);
  assert.match(said().at(-1), /^OpenAI: 1 line\(s\) go there .*; 1 spoken before stay as they are$/);
});

test("a dry run estimates a Russian or Ukrainian line at their slower pace per word", async (t) => {
  const audioDir = fs.mkdtempSync(path.join(os.tmpdir(), "explaincast-voice-"));
  t.after(() => fs.rmSync(audioDir, { recursive: true, force: true }));
  const [line] = await makeVoice({ audioDir, voice: "marin", style: "plain", language: "ru" }).prepare([{ id: "a", text: "Раз два три четыре." }], { dry: true });
  assert.strictEqual(line.ms, 4 * 480 + 500);
});

test("a line the voice keeps getting wrong is spoken again on the next run, not kept", async (t) => {
  const heard = [];
  const { audioDir, calls } = cloudVoice(t, heard);
  const voice = () => makeVoice({ audioDir, voice: "openai", style: "plain", env: {} });
  await assert.rejects(voice().prepare([{ id: "a", text: "Save it now." }]), /rephrase the line[\s\S]*the next run speaks the line again/);
  assert.strictEqual(calls.length, 6, "three tries");
  assert.ok(fs.existsSync(path.join(audioDir, "a.wav")), "the last try stays to be listened to");
  heard.push({ word: "Save", start: 0, end: 0.2 }, { word: "it", start: 0.2, end: 0.3 }, { word: "now.", start: 0.3, end: 0.5 });
  const [line] = await voice().prepare([{ id: "a", text: "Save it now." }]);
  assert.strictEqual(calls[6].url.split("/").at(-1), "speech");
  assert.strictEqual(line.words.length, 3);
});

test("the paid calls of a run are said and logged in the video's audio folder", async (t) => {
  const heard = [{ word: "Save", start: 0, end: 0.2 }, { word: "it.", start: 0.2, end: 0.4 }];
  const { audioDir } = cloudVoice(t, heard);
  await makeVoice({ audioDir, voice: "openai", style: "plain", env: {} }).prepare([{ id: "a", text: "Save it." }, { id: "b", text: "Save it." }]);
  const said = console.log.mock.calls.map((c) => String(c.arguments[0])).find((l) => /call\(s\)/.test(l));
  assert.strictEqual(said, "OpenAI: 2 speech call(s) for 16 characters and 2 transcription call(s) for 1 s of audio this run (each run adds a line to audio/calls.log)");
  assert.match(fs.readFileSync(path.join(audioDir, "calls.log"), "utf8"), /^\S+Z openai speech=2 characters=16 transcriptions=2 audio_s=1\n$/);
  await makeVoice({ audioDir, voice: "openai", style: "plain", env: {} }).prepare([{ id: "a", text: "Save it." }]);
  assert.strictEqual(fs.readFileSync(path.join(audioDir, "calls.log"), "utf8").split("\n").length, 2, "a run that sends nothing logs nothing");
});

test("a name the transcript spells its own way is no reason to pay for the line again", async (t) => {
  const heard = ["Потом", "включаем", "галочку", "Старт", "он", "клик."].map((word, i) => ({ word, start: i * 0.3, end: i * 0.3 + 0.25 }));
  const { audioDir, calls } = cloudVoice(t, heard);
  await makeVoice({ audioDir, voice: "openai", style: "plain", env: {} }).prepare([{ id: "a", text: "Потом включаем галочку Start on click." }]);
  assert.strictEqual(calls.length, 2, "spoken once");
});

test("a swallowed ending, or something else said, still has the line spoken again", async (t) => {
  const swallowed = cloudVoice(t, ["Save", "it", "now."].map((word, i) => ({ word, start: i * 0.3, end: i * 0.3 + 0.25 })));
  const voice = (audioDir) => makeVoice({ audioDir, voice: "openai", style: "plain", env: {} });
  await assert.rejects(voice(swallowed.audioDir).prepare([{ id: "a", text: "Save it now. Then close the window." }]), /rephrase the line/);
  assert.strictEqual(swallowed.calls.length, 6, "three tries");
});

test("a long run heard as other words has the line spoken again", async (t) => {
  const differs = cloudVoice(t, ["Open", "the", "big", "red", "menu", "on", "the", "left", "today."].map((word, i) => ({ word, start: i * 0.3, end: i * 0.3 + 0.25 })));
  await assert.rejects(makeVoice({ audioDir: differs.audioDir, voice: "openai", style: "plain", env: {} }).prepare([{ id: "a", text: "Open the settings page and pick your plan today." }]), /rephrase the line/);
  assert.strictEqual(differs.calls.length, 6);
});

test("a line ending on a sum the transcript writes with its sign is spoken once", async (t) => {
  const heard = ["You", "are", "owed", "$34."].map((word, i) => ({ word, start: i * 0.3, end: i * 0.3 + 0.25 }));
  const { audioDir, calls } = cloudVoice(t, heard);
  await makeVoice({ audioDir, voice: "openai", style: "plain", env: {} }).prepare([{ id: "a", text: "You are owed 34 dollars." }]);
  assert.strictEqual(calls.length, 2, "spoken once");
});
