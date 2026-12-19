// The engine and voice a "voice" setting means, and the engine a clip's stamp
// names. One engine per model, so two settings for one model are one narrator.
const local = require("./local");
const openai = require("./openai");
const { PROVIDERS, DEFAULT_MODEL, findModel, modelsOf, localDate, current, voiceFor } = require("./models");

const engines = new Map();
function engineFor(model) {
  if (!engines.has(model.id)) engines.set(model.id, build(model));
  return engines.get(model.id);
}

function build(model) {
  if (model.api === "speech") return model.id === openai.model ? openai : openai.speechEngine(model);
  if (model.api === "realtime") return require("./realtime").engine(model);
  if (model.api === "gemini") return require("./gemini").engine(model);
  return require("./gcloud").engine(model);
}

// The engine whose clips carry `model` in their stamp ("kokoro-82m",
// "gpt-4o-mini-tts", "gemini-3.8-flash-tts"), even one that has stopped working.
function engineOfModel(model) {
  if (model === local.model) return local;
  const m = findModel(model);
  return m ? engineFor(m) : null;
}

const SHAPE = '"voice" is "local", "openai", a voice\'s name, both as in "openai/cedar", or a provider\'s model and voice as in "google:gemini-3.8-flash-tts/Kore"';

// A model and one of its voices, as of `today`: a model that has stopped
// working means what replaced it, with the voice kept when it has it.
function modelVoice(provider, id, name, today, setting) {
  if (!PROVIDERS.includes(provider)) throw new Error(`"voice" names "openai" or "google" before the colon (got "${setting}")`);
  const model = findModel(id.trim().toLowerCase());
  if (!model) throw new Error(`"voice": ${provider} has no speech model "${id}"; its models are ${modelsOf(provider).join(", ")} (got "${setting}")`);
  if (model.provider !== provider) throw new Error(`"voice": ${model.id} is ${model.provider}'s, as in "${model.provider}:${model.id}/${model.voice}" (got "${setting}")`);
  const now = current(model, today);
  return { engine: engineFor(now), voice: voiceFor(now, name || model.voice) };
}

// "openai" and a voice's name have always meant gpt-4o-mini-tts and that name
// as written, until the model stops working.
function openaiVoice(name, today) {
  const model = findModel(DEFAULT_MODEL.openai);
  const now = current(model, today);
  return now === model ? { engine: openai, voice: name } : { engine: engineFor(now), voice: voiceFor(now, name) };
}

// video.json "voice": an engine ("local", "openai", "google"), one of its
// voices ("af_heart", "marin"), both ("openai/cedar"), or a provider's model
// and one of its voices ("google:gemini-3.8-flash-tts/Kore",
// "openai:gpt-realtime-2.1/cedar"). `today` is YYYY-MM-DD.
function parseVoice(setting, today = localDate()) {
  const [first, name, ...rest] = String(setting).trim().split("/");
  if (rest.length) throw new Error(`${SHAPE} (got "${setting}")`);
  const colon = first.indexOf(":");
  if (colon >= 0) return modelVoice(first.slice(0, colon), first.slice(colon + 1), name, today, setting);
  if (first === "local") return { engine: local, voice: name || local.voice };
  if (first === "openai" || first === "cloud") return openaiVoice(name || openai.voice, today);
  if (first === "google") return modelVoice("google", DEFAULT_MODEL.google, name, today, setting);
  if (name != null) throw new Error(`${SHAPE} (got "${setting}")`);
  return local.hasVoice(first) ? { engine: local, voice: first } : openaiVoice(first, today);
}

module.exports = { parseVoice, engineFor, engineOfModel };
