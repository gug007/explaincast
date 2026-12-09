// macOS's own voices, for a narration the local voice can't speak (Russian,
// Ukrainian, any language but English): the best voice installed for the
// video's language says a line, and Apple's on-device dictation times its
// words. Both are free and run on this Mac, so nothing is sent anywhere. A
// voice comes built in, or better as an "Enhanced" or "Premium" download from
// System Settings; dictation needs macOS 26 or later.
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync, spawnSync } = require("child_process");
const { helper } = require("./helpers");

const RATE = 24000;
const MANAGE = "System Settings > Accessibility > Spoken Content > System voice > Manage Voices";

function run(args, input) {
  const r = spawnSync(helper("applevoice"), args, { encoding: "utf8", input, maxBuffer: 1 << 24 });
  if (r.error) throw r.error;
  if (r.status !== 0) throw new Error((r.stderr || "").trim() || `applevoice ${args[0]} failed`);
  return r.stdout;
}

const installed = (language) => JSON.parse(run(["voices", language]));

// The voice to speak `language` with, from `voices` (installed()): the one
// named, if any, else the best of them, Premium before Enhanced before the
// built-in one.
function choose(voices, language, name = null) {
  if (!voices.length) throw new Error(`macOS has no voice for "${language}". Add one in ${MANAGE}, or set "voice": "openai" in video.json`);
  const named = name ? voices.filter((v) => v.name.toLowerCase() === name.toLowerCase() || v.id === name) : voices;
  if (!named.length) throw new Error(`macOS has no voice "${name}" for "${language}"; it has ${[...new Set(voices.map((v) => v.name))].join(", ")}`);
  return [...named].sort((a, b) => b.quality - a.quality)[0];
}

// A note when the voice is the built-in one and a better one is a download
// away, else null.
function better(voice) {
  if (voice.quality > 1) return null;
  return `${voice.name} is macOS's built-in ${voice.language} voice; its Enhanced or Premium version sounds better. Download it in ${MANAGE}; a new video uses it, and --respeak voices this one's lines with it`;
}

// The voice id for `voice` ("Milena", an id, or null for the best) in `language`.
function resolve(voice, language) {
  if (voice && voice.startsWith("com.apple.")) return voice;
  if (!language) throw new Error('macOS\'s voices need the narration\'s language: set "language" in video.json, as in "ru"');
  return choose(installed(language), language, voice).id;
}

async function speak(text, { voice }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "explaincast-apple-"));
  try {
    const raw = path.join(dir, "line.wav");
    run(["say", voice, raw], text);
    return execFileSync("ffmpeg", ["-v", "error", "-i", raw, "-ac", "1", "-ar", String(RATE), "-c:a", "pcm_s16le", "-f", "wav", "-"], { maxBuffer: 1 << 28 });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

async function transcribe(file, { language }) {
  return JSON.parse(run(["words", file, language]));
}

// Checks the voice and readies dictation for `language`, downloading it from
// Apple once. Returns what it did.
async function setup(log = () => {}, { voice, language } = {}) {
  const did = [];
  if (!language) throw new Error('macOS\'s voices need the narration\'s language: set "language" in video.json, as in "ru"');
  const chosen = choose(installed(language), language, voice && !voice.startsWith("com.apple.") ? voice : null);
  const note = better(chosen);
  if (note) log(note);
  const out = run(["ready", language]);
  if (out.includes("downloading")) {
    log(`downloaded Apple's ${language} dictation, which times the words`);
    did.push(`downloaded Apple's ${language} dictation`);
  }
  return did;
}

module.exports = {
  name: "apple",
  model: "apple-speech",
  voice: null,
  jobs: 2,
  styled: false,
  // A voice says the same text the same way every time.
  respeaks: false,
  hasVoice: (name) => /^com\.apple\./.test(name),
  resolve,
  speak,
  transcribe,
  setup,
  choose,
  better,
};
