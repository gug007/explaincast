// Gemini's speech models as the cloud voice, through the Gemini API's
// Interactions endpoint with a key from Google AI Studio. A piece comes back
// as a 24 kHz WAV, or as raw 16-bit PCM.
const { wavPcm, isWav } = require("./pcm");
const { shared, speakPieces } = require("./google");

const ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/interactions";
const MAX_BYTES = 3000;
const RATE = 24000;

function body(model, voice, text, style) {
  const how = String(style ?? "").trim();
  const content = { type: "text", text, ...(how && { annotations: [{ type: "speech_metadata", style: how }] }) };
  return {
    model,
    input: [{ type: "user_input", content: [content] }],
    response_format: { type: "audio" },
    generation_config: { speech_config: [{ voice }] },
  };
}

// The last audio in the answer: an Interactions step's, or a part's in a
// generateContent-shaped answer.
function found(reply) {
  const steps = (reply?.steps || []).filter((s) => s?.type === "model_output").reverse();
  for (const step of steps) {
    const audio = [...(step.content || [])].reverse().find((c) => c?.type === "audio" && typeof c.data === "string");
    if (audio) return { data: audio.data, mime: audio.mime_type || "audio/wav", rate: audio.sample_rate };
  }
  const part = [...(reply?.candidates?.[0]?.content?.parts || [])].reverse().find((p) => typeof p?.inlineData?.data === "string");
  return part ? { data: part.inlineData.data, mime: part.inlineData.mimeType || "audio/L16;rate=24000" } : null;
}

const rateIn = (mime) => Number(/(?:^|;)\s*rate=(\d+)/i.exec(mime)?.[1]) || null;

// { pcm, rate } from an answer.
function audioOf(reply) {
  const audio = found(reply);
  if (!audio) {
    const blocked = reply?.promptFeedback?.blockReason;
    throw new Error(blocked ? `Google refused the text (${blocked})` : `Google sent no audio (${reply?.status || "no audio came back"})`);
  }
  const bytes = Buffer.from(audio.data, "base64");
  if (isWav(bytes)) return wavPcm(bytes);
  return { pcm: bytes, rate: audio.rate || rateIn(audio.mime) || RATE };
}

const speakWith = (model, text, { voice, style, label }) =>
  speakPieces(text, { url: ENDPOINT, account: "gemini", maxBytes: MAX_BYTES, label, body: (piece) => body(model.id, voice, piece, style), audioOf });

function engine(model) {
  return {
    ...shared(model),
    key: "gemini",
    jobs: 3,
    // A generative voice now and then drops a word, and says it the next time.
    respeaks: true,
    speak: (text, opts) => speakWith(model, text, opts),
  };
}

module.exports = { engine, body, audioOf };
