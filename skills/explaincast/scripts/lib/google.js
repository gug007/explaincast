// What Google's two voices share. Google has no word timings, so a clip's
// words are timed by OpenAI's Whisper when there is an OpenAI key, else by the
// local voice's Whisper on this Mac, which hears English only.
const local = require("./local");
const openai = require("./openai");
const { keySteps, apiKey } = require("./keys");
const { post, summarize } = require("./http");
const { pcmWav, pieces } = require("./pcm");

const NO_TIMING =
  "a Google voice's words are timed by OpenAI's Whisper or the local voice's, and there is neither: add an OpenAI API key, or set up the local voice (take.sh does when the video's voice is \"local\"), so the video can time its words";

// "openai", "local" or null.
function timer({ openaiKey = openai.hasKey(), localVoice = local.installed() } = {}) {
  if (openaiKey) return "openai";
  return localVoice ? "local" : null;
}

async function transcribe(wav, opts) {
  const by = timer();
  if (by === "openai") return openai.transcribe(wav, opts);
  if (by === "local") return local.transcribe(wav);
  throw new Error(`${opts.label}: ${NO_TIMING}`);
}

// A line the local Whisper can't hear needs OpenAI's.
function cannotSay(text, { openaiKey = openai.hasKey() } = {}) {
  if (openaiKey || !local.cannotSay(text)) return null;
  return "a Google voice's words are timed by the local voice's Whisper when there is no OpenAI API key, and it hears English only; add an OpenAI API key to time a line in another language";
}

// What to do about the refusals a new key meets, after Google's own words.
function hint(said, account) {
  const has = (s) => said.includes(s);
  if (has("API key not valid") || has("API_KEY_INVALID")) return `Google didn't accept the key. Save it again:\n${keySteps(account)}`;
  if (account !== "google-cloud") return "";
  if (has("has not been used") || has("SERVICE_DISABLED") || has("is disabled")) {
    return "Turn on the Cloud Text-to-Speech API for the key's project: https://console.cloud.google.com/apis/library/texttospeech.googleapis.com";
  }
  if (has("API_KEY_SERVICE_BLOCKED") || has("are blocked")) {
    return "The key isn't allowed to call this API. In Google Cloud > Credentials, add it to the key's API restrictions, or use a key without restrictions";
  }
  if (has("billing") || has("BILLING")) return "Turn on billing for the key's project: https://console.cloud.google.com/billing";
  return "";
}

function refusal(label, status, body, account) {
  const said = summarize(body);
  const fix = hint(body, account);
  return new Error(`${label}: Google returned ${status}: ${said}${fix ? `\n      ${fix}` : ""}`);
}

const googleError = async (label, res, account) => refusal(label, res.status, await res.text(), account);

// Each piece of a line asked for in turn, the audio joined into one clip.
// `audioOf` reads { pcm, rate } from an answer.
async function speakPieces(text, { url, account, maxBytes, label, body, audioOf }) {
  const key = apiKey(account);
  const parts = [];
  let rate = 24000;
  for (const piece of pieces(text, maxBytes)) {
    const res = await post(url, {
      method: "POST",
      headers: { "x-goog-api-key": key, "Content-Type": "application/json" },
      body: JSON.stringify(body(piece)),
    }, label);
    if (!res.ok) throw await googleError(label, res, account);
    let audio;
    try {
      audio = audioOf(await res.json());
    } catch (e) {
      throw new Error(`${label}: ${e.message}`);
    }
    parts.push(audio.pcm);
    rate = audio.rate;
  }
  return pcmWav(Buffer.concat(parts), rate);
}

// The engine fields both Google voices share.
const shared = (model) => ({
  name: "google",
  model: model.id,
  voice: model.voice,
  styled: model.styled,
  transcribe,
  cannotSay: (text) => cannotSay(text),
  // Who a clip goes to for its words' times (an account in keys.js), or null
  // when this Mac times them.
  timedBy: () => (timer() === "openai" ? "openai" : null),
  release: () => local.release(),
});

module.exports = { timer, transcribe, cannotSay, hint, refusal, speakPieces, shared, NO_TIMING };
