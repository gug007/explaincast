const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const realtime = require("../skills/explaincast/scripts/lib/realtime");
const gemini = require("../skills/explaincast/scripts/lib/gemini");
const gcloud = require("../skills/explaincast/scripts/lib/gcloud");
const google = require("../skills/explaincast/scripts/lib/google");
const { findModel } = require("../skills/explaincast/scripts/lib/models");
const { pcmWav, wavPcm } = require("../skills/explaincast/scripts/lib/pcm");
const { makeVoice } = require("../skills/explaincast/scripts/lib/voice");
const local = require("../skills/explaincast/scripts/lib/local");
const { wav } = local;
const { keySteps } = require("../skills/explaincast/scripts/lib/keys");

const BEFORE = "2026-12-10";
const b64 = (bytes) => Buffer.from(bytes).toString("base64");

function withEnv(t, vars) {
  const was = Object.fromEntries(Object.keys(vars).map((k) => [k, process.env[k]]));
  Object.assign(process.env, vars);
  t.after(() => {
    for (const [k, v] of Object.entries(was)) {
      if (v == null) delete process.env[k];
      else process.env[k] = v;
    }
  });
}

// OpenAI's side of a realtime session: answers each event the client sends
// with `reply(event)`'s events.
class FakeSocket extends EventTarget {
  constructor(reply, opening = [{ type: "session.created" }]) {
    super();
    this.sent = [];
    this.reply = reply;
    setImmediate(() => opening.forEach((e) => this.emit(e)));
  }
  emit(event) {
    this.dispatchEvent(Object.assign(new Event("message"), { data: JSON.stringify(event) }));
  }
  send(text) {
    const event = JSON.parse(text);
    this.sent.push(event);
    const replies = this.reply(event) || [];
    setImmediate(() => replies.forEach((e) => this.emit(e)));
  }
  close() {
    this.closed = true;
  }
}

const reads = (chunks, done = { status: "completed" }) => (event) => {
  if (event.type === "session.update") return [{ type: "session.updated" }];
  if (event.type === "response.create") return [...chunks.map((c) => ({ type: "response.output_audio.delta", delta: b64(c) })), { type: "response.done", response: done }];
  return [];
};

test("a realtime session only speaks, never listens, and is told to read the line as written", () => {
  const plain = realtime.sessionUpdate("marin", "");
  assert.deepStrictEqual(plain, {
    type: "session.update",
    session: {
      type: "realtime",
      output_modalities: ["audio"],
      instructions: realtime.READ_ONLY,
      audio: { input: { turn_detection: null }, output: { format: { type: "audio/pcm", rate: 24000 }, voice: "marin", speed: 1 } },
    },
  });
  assert.ok(realtime.sessionUpdate("cedar", " calm ").session.instructions.endsWith("\n\nHow to sound: calm"));
  const item = realtime.pieceItem('Say "hi".');
  assert.deepStrictEqual(JSON.parse(item.item.content[0].text), { require_repeat_verbatim: true, text: 'Say "hi".' });
  assert.deepStrictEqual([item.type, item.item.role, item.item.content[0].type], ["conversation.item.create", "user", "input_text"]);
});

test("a realtime reading collects every audio delta until the response is done", async () => {
  const ws = new FakeSocket(reads([[1, 0, 2, 0], [3, 0]]));
  const pcm = await realtime.read(ws, ["Hello there."], "cedar", "warm");
  assert.deepStrictEqual(pcm, Buffer.from([1, 0, 2, 0, 3, 0]));
  assert.deepStrictEqual(ws.sent.map((e) => e.type), ["session.update", "conversation.item.create", "response.create"]);
  assert.deepStrictEqual(ws.sent[2], { type: "response.create", response: { output_modalities: ["audio"] } });
  assert.strictEqual(ws.sent[0].session.audio.output.voice, "cedar");
});

test("a realtime response that isn't complete, or an error event, says why", async () => {
  assert.doesNotThrow(() => realtime.finished({ status: "completed" }));
  assert.throws(() => realtime.finished({ status: "incomplete", status_details: { reason: "content_filter" } }), /OpenAI stopped reading \(content_filter\)/);
  assert.throws(() => realtime.finished({ status: "failed", status_details: { error: { message: "quota" } } }), /OpenAI: quota/);
  const refused = new FakeSocket(() => [], [{ type: "error", error: { code: "invalid_api_key", message: "Incorrect API key provided" } }]);
  await assert.rejects(realtime.read(refused, ["Hi."], "marin", ""), (e) => e.code === "invalid_api_key" && /Incorrect API key/.test(e.message));
  const silent = new FakeSocket(() => [], []);
  await assert.rejects(realtime.read(silent, ["Hi."], "marin", "", 20), /stopped answering/);
});

test("a realtime clip is a 24 kHz WAV, with the key sent as a subprotocol when the header didn't arrive", async (t) => {
  withEnv(t, { OPENAI_API_KEY: "sk-test" });
  const dialed = [];
  const connect = (model, key, asProtocol) => {
    dialed.push([model, key, asProtocol]);
    if (!asProtocol) return new FakeSocket(() => [], [{ type: "error", error: { message: "Missing bearer or basic authentication in header" } }]);
    return new FakeSocket(reads([[5, 0, 6, 0]]));
  };
  const clip = await realtime.speakWith(findModel("gpt-realtime-2.1-mini"), "Hi.", { voice: "marin", style: "", label: "tts a" }, connect);
  assert.deepStrictEqual(dialed, [["gpt-realtime-2.1-mini", "sk-test", false], ["gpt-realtime-2.1-mini", "sk-test", true]]);
  assert.deepStrictEqual(wavPcm(clip), { pcm: Buffer.from([5, 0, 6, 0]), rate: 24000 });

  const refusing = () => new FakeSocket(() => [], [{ type: "error", error: { code: "invalid_api_key", message: "Incorrect API key provided" } }]);
  await assert.rejects(realtime.speakWith(findModel("gpt-realtime-2.1"), "Hi.", { voice: "marin", label: "tts b" }, refusing), (e) => /tts b: OpenAI refused the API key/.test(e.message) && e.message.includes(keySteps("openai")));
});

test("a Gemini request names the model and voice, and a style only when there is one", () => {
  assert.deepStrictEqual(gemini.body("gemini-3.8-flash-tts", "Kore", "Hello.", ""), {
    model: "gemini-3.8-flash-tts",
    input: [{ type: "user_input", content: [{ type: "text", text: "Hello." }] }],
    response_format: { type: "audio" },
    generation_config: { speech_config: [{ voice: "Kore" }] },
  });
  assert.deepStrictEqual(gemini.body("gemini-3.8-flash-tts", "Puck", "Hi.", "warm")["input"][0].content[0].annotations, [{ type: "speech_metadata", style: "warm" }]);
});

test("Gemini's audio is the last model output's, as a WAV or raw PCM at its rate", () => {
  const clip = pcmWav(Buffer.from([1, 0, 2, 0]), 24000);
  const steps = {
    steps: [
      { type: "user_input", content: [{ type: "text", text: "Hello." }] },
      { type: "model_output", content: [{ type: "audio", data: b64(pcmWav(Buffer.from([9, 0]), 24000)), mime_type: "audio/wav" }] },
      { type: "model_output", content: [{ type: "text", text: "ok" }, { type: "audio", data: b64(clip) }] },
    ],
  };
  assert.deepStrictEqual(gemini.audioOf(steps), { pcm: Buffer.from([1, 0, 2, 0]), rate: 24000 });
  const l16 = { steps: [{ type: "model_output", content: [{ type: "audio", data: b64([3, 0, 4, 0]), mime_type: "audio/l16", sample_rate: 22050 }] }] };
  assert.deepStrictEqual(gemini.audioOf(l16), { pcm: Buffer.from([3, 0, 4, 0]), rate: 22050 });
  const parts = { candidates: [{ content: { parts: [{ inlineData: { mimeType: "audio/L16;codec=pcm;rate=16000", data: b64([5, 0]) } }] } }] };
  assert.deepStrictEqual(gemini.audioOf(parts), { pcm: Buffer.from([5, 0]), rate: 16000 });
  const noRate = { steps: [{ type: "model_output", content: [{ type: "audio", data: b64([6, 0]), mime_type: "audio/l16" }] }] };
  assert.strictEqual(gemini.audioOf(noRate).rate, 24000);
  assert.throws(() => gemini.audioOf({ promptFeedback: { blockReason: "SAFETY" } }), /Google refused the text \(SAFETY\)/);
  assert.throws(() => gemini.audioOf({ status: "failed" }), /Google sent no audio \(failed\)/);
});

test("a Cloud request takes its language from the voice and asks for 24 kHz LINEAR16", () => {
  assert.deepStrictEqual(gcloud.body("de-DE-Neural2-B", "Hallo."), {
    input: { text: "Hallo." },
    voice: { languageCode: "de-DE", name: "de-DE-Neural2-B" },
    audioConfig: { audioEncoding: "LINEAR16", sampleRateHertz: 24000 },
  });
  assert.strictEqual(gcloud.body("cmn-CN-Wavenet-A", "x").voice.languageCode, "cmn-CN");
  assert.deepStrictEqual(gcloud.audioOf({ audioContent: b64(pcmWav(Buffer.from([1, 0]), 24000)) }), { pcm: Buffer.from([1, 0]), rate: 24000 });
  assert.throws(() => gcloud.audioOf({}), /Google Cloud sent no audio/);
});

test("Google's refusals say what to do about a new key", () => {
  const disabled = google.refusal("tts a", 403, '{"error":{"code":403,"message":"Cloud Text-to-Speech API has not been used in project 1 before or it is disabled.","status":"PERMISSION_DENIED"}}', "google-cloud");
  assert.match(disabled.message, /^tts a: Google returned 403: Cloud Text-to-Speech API has not been used/);
  assert.match(disabled.message, /https:\/\/console\.cloud\.google\.com\/apis\/library\/texttospeech\.googleapis\.com/);
  assert.match(google.refusal("tts a", 403, '{"error":{"message":"This API method requires billing to be enabled."}}', "google-cloud").message, /https:\/\/console\.cloud\.google\.com\/billing/);
  assert.match(google.refusal("tts a", 400, '{"error":{"message":"API key not valid. Please pass a valid API key.","status":"INVALID_ARGUMENT"}}', "gemini").message, /aistudio\.google\.com\/apikey[\s\S]*(-a gemini -U|key\.js" gemini)/);
  assert.strictEqual(google.refusal("tts a", 500, "boom", "gemini").message, "tts a: Google returned 500: boom");
});

test("a Google voice's words are timed by OpenAI's Whisper, else the local one, else not at all", () => {
  assert.strictEqual(google.timer({ openaiKey: true, localVoice: true }), "openai");
  assert.strictEqual(google.timer({ openaiKey: false, localVoice: true }), "local");
  assert.strictEqual(google.timer({ openaiKey: false, localVoice: false }), null);
  assert.match(google.NO_TIMING, /add an OpenAI API key, or set up the local voice/);
  assert.strictEqual(google.cannotSay("Всё готово.", { openaiKey: true }), null);
  assert.strictEqual(google.cannotSay("All done.", { openaiKey: false }), null);
  assert.match(google.cannotSay("Всё готово.", { openaiKey: false }), /add an OpenAI API key to time a line in another language/);
});

// A cloud voice's requests answered: speech with a short clip, a
// transcription with `heard`. Returns the clips' folder and every request.
function stubCloud(t, heard, speech) {
  const audioDir = fs.mkdtempSync(path.join(os.tmpdir(), "explaincast-cloud-"));
  const real = global.fetch;
  t.after(() => {
    fs.rmSync(audioDir, { recursive: true, force: true });
    global.fetch = real;
  });
  t.mock.method(console, "log", () => {});
  const calls = [];
  global.fetch = async (url, init) => {
    calls.push({ url, headers: init.headers, body: typeof init.body === "string" ? JSON.parse(init.body) : null });
    if (url.endsWith("/transcriptions")) return new Response(JSON.stringify({ words: heard }));
    return speech(url);
  };
  return { audioDir, calls };
}

const HEARD = [{ word: "Save", start: 0, end: 0.2 }, { word: "it", start: 0.2, end: 0.3 }, { word: "now.", start: 0.3, end: 0.5 }];
const CLIP = wav(new Float32Array(12000).fill(0.1));

test("a Gemini voice speaks a line with the Gemini key, is timed by Whisper, and stamps its model", async (t) => {
  withEnv(t, { OPENAI_API_KEY: "sk-test", GEMINI_API_KEY: "gm-test" });
  const { audioDir, calls } = stubCloud(t, HEARD, () => new Response(JSON.stringify({ steps: [{ type: "model_output", content: [{ type: "audio", data: b64(CLIP), mime_type: "audio/wav" }] }] })));
  const voice = makeVoice({ audioDir, voice: "google:gemini-3.8-flash-tts/Puck", style: "plain", env: {}, today: BEFORE });
  assert.deepStrictEqual(voice.narrator, { engine: "google", model: "gemini-3.8-flash-tts", voice: "Puck", kept: false });
  const [line] = await voice.prepare([{ id: "a", text: "Save it now." }]);
  assert.deepStrictEqual([line.ms, line.words], [500, HEARD]);
  assert.deepStrictEqual(calls.map((c) => c.url), ["https://generativelanguage.googleapis.com/v1beta/interactions", "https://api.openai.com/v1/audio/transcriptions"]);
  assert.strictEqual(calls[0].headers["x-goog-api-key"], "gm-test");
  assert.deepStrictEqual(calls[0].body, gemini.body("gemini-3.8-flash-tts", "Puck", "Save it now.", "plain"));
  assert.strictEqual(fs.readFileSync(path.join(audioDir, "a.txt"), "utf8"), "gemini-3.8-flash-tts/Puck\nplain\nSave it now.");
});

test("a Cloud voice speaks with the Google Cloud key and no style", async (t) => {
  withEnv(t, { OPENAI_API_KEY: "sk-test", GOOGLE_CLOUD_API_KEY: "gc-test" });
  const { audioDir, calls } = stubCloud(t, HEARD, () => new Response(JSON.stringify({ audioContent: b64(CLIP) })));
  const voice = makeVoice({ audioDir, voice: "google:google-neural2/en-GB-Neural2-B", style: "plain", env: {}, today: BEFORE });
  const [line] = await voice.prepare([{ id: "a", text: "Save it now." }]);
  assert.strictEqual(line.ms, 500);
  assert.strictEqual(calls[0].url, "https://texttospeech.googleapis.com/v1/text:synthesize");
  assert.strictEqual(calls[0].headers["x-goog-api-key"], "gc-test");
  assert.deepStrictEqual(calls[0].body.voice, { languageCode: "en-GB", name: "en-GB-Neural2-B" });
  assert.strictEqual(fs.readFileSync(path.join(audioDir, "a.txt"), "utf8"), "google-neural2/en-GB-Neural2-B\n\nSave it now.");
});

test("tts-1 is asked without instructions, and switching model speaks the line again", async (t) => {
  withEnv(t, { OPENAI_API_KEY: "sk-test" });
  const { audioDir, calls } = stubCloud(t, HEARD, () => new Response(CLIP));
  const narration = [{ id: "a", text: "Save it now." }];
  await makeVoice({ audioDir, voice: "openai:tts-1/nova", style: "plain", env: {}, today: BEFORE }).prepare(narration);
  assert.deepStrictEqual(calls[0].body, { model: "tts-1", voice: "nova", input: "Save it now.", response_format: "wav" });
  await makeVoice({ audioDir, voice: "openai:tts-1-hd/nova", style: "plain", env: {}, today: BEFORE }).prepare(narration);
  assert.strictEqual(calls.length, 4);
  assert.strictEqual(calls[2].body.model, "tts-1-hd");
});

test("a changed line in a video spoken by a model that has stopped working asks for --respeak", async (t) => {
  withEnv(t, { OPENAI_API_KEY: "sk-test" });
  const { audioDir, calls } = stubCloud(t, HEARD, () => new Response(CLIP));
  const narration = [{ id: "a", text: "Save it now." }];
  await makeVoice({ audioDir, voice: "openai", style: "plain", env: {}, today: BEFORE }).prepare(narration);
  const later = makeVoice({ audioDir, style: "plain", env: {}, settings: {}, today: "2027-01-06" });
  assert.deepStrictEqual(later.narrator, { engine: "openai", model: "gpt-4o-mini-tts", voice: "marin", kept: true });
  await later.prepare(narration);
  assert.strictEqual(calls.length, 2, "the clip already spoken is kept");
  await assert.rejects(later.prepare([{ id: "a", text: "Save it later." }]), /gpt-4o-mini-tts, which stopped working on 2027-01-06[\s\S]*--respeak/);
});

test("a hide term stops each of the four cloud voices before anything is sent, and says where it would go", async (t) => {
  withEnv(t, { OPENAI_API_KEY: "sk-test", GEMINI_API_KEY: "gm-test", GOOGLE_CLOUD_API_KEY: "gc-test" });
  const { audioDir, calls } = stubCloud(t, HEARD, () => new Response(CLIP));
  const socket = t.mock.method(global, "WebSocket", () => assert.fail("no socket in this test"));
  const kinds = {
    openai: "OpenAI",
    "openai:gpt-realtime-2.1/cedar": "OpenAI",
    "google:gemini-3.8-flash-tts/Kore": "Gemini and OpenAI",
    "google:google-neural2/en-GB-Neural2-B": "Google Cloud and OpenAI",
  };
  for (const [setting, to] of Object.entries(kinds)) {
    const voice = makeVoice({ audioDir, voice: setting, style: "plain", env: {}, today: BEFORE, hide: ["Acme"] });
    await assert.rejects(voice.prepare([{ id: "a", text: "Open Acme now." }]), new RegExp(`^Error: nothing was sent to ${to}: [\\s\\S]*line "a": "Acme"`), setting);
  }
  assert.deepStrictEqual({ requests: calls.length, sockets: socket.mock.callCount() }, { requests: 0, sockets: 0 });
});

test("the local voice sends nothing, so a hide term in a line doesn't stop it", async (t) => {
  const audioDir = fs.mkdtempSync(path.join(os.tmpdir(), "explaincast-cloud-"));
  t.after(() => fs.rmSync(audioDir, { recursive: true, force: true }));
  t.mock.method(console, "log", () => {});
  t.mock.method(local, "speak", async () => CLIP);
  t.mock.method(local, "transcribe", async () => HEARD);
  const voice = makeVoice({ audioDir, voice: "local", style: "plain", env: {}, today: BEFORE, hide: ["Acme"] });
  await voice.prepare([{ id: "a", text: "Open Acme now." }]);
  assert.strictEqual(local.speak.mock.callCount(), 1);
});
