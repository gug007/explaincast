// Every cloud voice explaincast can speak with: OpenAI's and Google's speech
// models, their voices, and when a model stops working. lpm's Video settings
// offers the same models and writes one into settings.json "voice".
const SPEECH_ENDS = "2027-01-06";

const SPEECH_VOICES = ["marin", "cedar", "alloy", "ash", "ballad", "coral", "echo", "fable", "nova", "onyx", "sage", "shimmer", "verse"];
const CLASSIC_VOICES = ["alloy", "ash", "coral", "echo", "fable", "nova", "onyx", "sage", "shimmer"];
const REALTIME_VOICES = ["marin", "cedar", "alloy", "ash", "ballad", "coral", "echo", "sage", "shimmer", "verse"];
const GEMINI_VOICES = [
  "Kore", "Puck", "Charon", "Zephyr", "Fenrir", "Leda", "Orus", "Aoede", "Callirrhoe", "Autonoe",
  "Enceladus", "Iapetus", "Umbriel", "Algieba", "Despina", "Erinome", "Algenib", "Rasalgethi", "Laomedeia", "Achernar",
  "Alnilam", "Schedar", "Gacrux", "Pulcherrima", "Achird", "Zubenelgenubi", "Vindemiatrix", "Sadachbia", "Sadaltager", "Sulafat",
];
// A Cloud voice's name says its family: en-US-Chirp3-HD-Kore, de-DE-Neural2-B.
const CLOUD_FAMILIES = ["Chirp3-HD", "Chirp-HD", "Studio", "Neural2", "Wavenet", "Standard", "Polyglot"];

// `api` is how it is called: OpenAI's speech endpoint, its Realtime API, the
// Gemini API, or Cloud Text-to-Speech. `styled` models take a description of
// how to sound.
const speech = (id, voices, voice, styled) => ({ id, provider: "openai", api: "speech", voices, voice, styled, retires: SPEECH_ENDS, replacedBy: "gpt-realtime-2.1-mini" });
const realtime = (id) => ({ id, provider: "openai", api: "realtime", voices: REALTIME_VOICES, voice: "marin", styled: true });
const gemini = (id) => ({ id, provider: "google", api: "gemini", voices: GEMINI_VOICES, voice: "Kore", styled: true });
const cloud = (id, family, name) => ({ id, provider: "google", api: "cloud", family, voice: `en-US-${family}-${name}`, styled: false });

const MODELS = [
  speech("gpt-4o-mini-tts", SPEECH_VOICES, "marin", true),
  speech("tts-1-hd", CLASSIC_VOICES, "alloy", false),
  speech("tts-1", CLASSIC_VOICES, "alloy", false),
  realtime("gpt-realtime-2.1-mini"),
  realtime("gpt-realtime-2.1"),
  gemini("gemini-3.8-flash-tts"),
  gemini("gemini-3.8-flash-lite-tts"),
  gemini("gemini-3.1-flash-tts-preview"),
  cloud("google-chirp3-hd", "Chirp3-HD", "Kore"),
  cloud("google-studio", "Studio", "O"),
  cloud("google-neural2", "Neural2", "F"),
  cloud("google-wavenet", "Wavenet", "F"),
  cloud("google-standard", "Standard", "F"),
  cloud("google-chirp-hd", "Chirp-HD", "F"),
  cloud("google-polyglot", "Polyglot", "1"),
];

const PROVIDERS = ["openai", "google"];
// What "openai" and "google" alone speak with.
const DEFAULT_MODEL = { openai: "gpt-4o-mini-tts", google: "gemini-3.8-flash-tts" };

const findModel = (id) => MODELS.find((m) => m.id === id) ?? null;
const modelsOf = (provider) => MODELS.filter((m) => m.provider === provider).map((m) => m.id);

// Today on this Mac, as YYYY-MM-DD: a model stops working on a local date.
function localDate(d = new Date()) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

const isRetired = (model, today = localDate()) => !!model.retires && today >= model.retires;

// `model`, or what replaced it once it stopped working.
function current(model, today = localDate()) {
  let m = model;
  while (isRetired(m, today) && m.replacedBy) m = findModel(m.replacedBy);
  return m;
}

// "en-US" from "en-US-Neural2-F", "cmn-CN" from "cmn-CN-Wavenet-A".
function cloudLanguage(voice) {
  const m = /^([a-z]{2,3}-[A-Za-z0-9]{2,4})-/.exec(voice);
  return m ? m[1] : null;
}

const cloudFamily = (voice) => CLOUD_FAMILIES.find((f) => voice.includes(`-${f}-`)) ?? null;

// The part of a voice a person says: "Kore" in en-US-Chirp3-HD-Kore.
function shortName(voice) {
  const family = cloudFamily(voice);
  return family ? voice.slice(voice.indexOf(`-${family}-`) + family.length + 2) : voice;
}

const hasVoice = (model, voice) => (model.api === "cloud" ? cloudFamily(voice) === model.family : model.voices.includes(voice));

// `voice` when the model has it, else the same name in its family (Kore in
// Gemini and Chirp 3 HD alike), else the model's default. A Cloud voice keeps
// its language.
function voiceFor(model, voice) {
  const name = String(voice ?? "").trim();
  if (hasVoice(model, name)) return name;
  const short = shortName(name).toLowerCase();
  if (model.api === "cloud") {
    const lang = cloudLanguage(name) ?? "en-US";
    const gemini = GEMINI_VOICES.find((v) => v.toLowerCase() === short);
    if (model.family === "Chirp3-HD") return `${lang}-Chirp3-HD-${gemini ?? "Kore"}`;
    return `${lang}-${model.family}-${shortName(model.voice)}`;
  }
  return model.voices.find((v) => v.toLowerCase() === short) ?? model.voice;
}

module.exports = { MODELS, PROVIDERS, DEFAULT_MODEL, findModel, modelsOf, localDate, isRetired, current, cloudLanguage, voiceFor };
