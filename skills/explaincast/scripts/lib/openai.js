// OpenAI's speech endpoint as the cloud voice (gpt-4o-mini-tts, tts-1-hd,
// tts-1), and Whisper's word onsets for any cloud voice's clip. Needs the
// user's own API key.
const fs = require("fs");
const { findModel } = require("./models");
const { keySteps, hasKey, apiKey } = require("./keys");
const { post } = require("./http");

const KEY_STEPS = keySteps("openai");

// A 401 is most often a key cut short when it was saved, so it says how to
// save it again; a 429 for quota is an account with no credit left.
function refusal(label, status, body) {
  if (status === 429 && body.includes("insufficient_quota")) {
    return new Error(`${label}: the OpenAI account is out of credit (429). Add a payment method or credits at https://platform.openai.com/settings/organization/billing, then run again.\n      OpenAI said: ${body}`);
  }
  if (status !== 401) return new Error(`${label}: ${status} ${body}`);
  return new Error(`${label}: OpenAI refused the API key (401). Check it is the right key and save it again:\n${KEY_STEPS}\n      OpenAI said: ${body}`);
}

const apiError = async (label, res) => refusal(label, res.status, await res.text());

// tts-1 and tts-1-hd take no "instructions".
async function speakWith(model, text, { voice, style, label }) {
  const body = { model: model.id, voice, input: text, ...(model.styled && { instructions: style }), response_format: "wav" };
  const res = await post("https://api.openai.com/v1/audio/speech", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey("openai")}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }, label);
  if (!res.ok) throw await apiError(label, res);
  return Buffer.from(await res.arrayBuffer());
}

// `names` (voice.js namesIn) are the line's names as written, which Whisper
// then spells that way. `language` (language.js) spares Whisper guessing it
// from a short clip, where Ukrainian is easily heard as Russian.
async function transcribe(wav, { label, names, language }) {
  const form = new FormData();
  form.append("model", "whisper-1");
  form.append("response_format", "verbose_json");
  form.append("timestamp_granularities[]", "word");
  if (names) form.append("prompt", names);
  if (language) form.append("language", language);
  // Not the clip's own name: that is the line's id, which may be a name to hide.
  form.append("file", new Blob([fs.readFileSync(wav)], { type: "audio/wav" }), "line.wav");
  const res = await post("https://api.openai.com/v1/audio/transcriptions", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey("openai")}` },
    body: form,
  }, label);
  if (!res.ok) throw await apiError(label, res);
  return ((await res.json()).words || []).map((w) => ({ word: w.word, start: w.start, end: w.end }));
}

function speechEngine(model) {
  return {
    name: "openai",
    model: model.id,
    voice: model.voice,
    key: "openai",
    // Lines voiced at once: each is a speech call and a transcription call, well
    // under a paid account's per-minute limits.
    jobs: 4,
    styled: model.styled,
    // The model sometimes swallows a short closing sentence, and says it right
    // when asked again.
    respeaks: true,
    speak: (text, opts) => speakWith(model, text, opts),
    transcribe,
  };
}

module.exports = {
  ...speechEngine(findModel("gpt-4o-mini-tts")),
  speechEngine,
  post,
  hasKey: () => hasKey("openai"),
  refusal,
  KEY_STEPS,
};
