// Google Cloud Text-to-Speech as the cloud voice: Chirp 3 HD, Studio, Neural2,
// WaveNet and the rest, with a Google Cloud API key on a project that has the
// Text-to-Speech API and billing turned on. A voice's name says its language.
const { cloudLanguage } = require("./models");
const { wavPcm } = require("./pcm");
const { shared, speakPieces } = require("./google");

const SYNTHESIZE = "https://texttospeech.googleapis.com/v1/text:synthesize";
// Under the 5,000 bytes a request may carry.
const MAX_BYTES = 4500;

const body = (voice, text) => ({
  input: { text },
  voice: { languageCode: cloudLanguage(voice) ?? "en-US", name: voice },
  audioConfig: { audioEncoding: "LINEAR16", sampleRateHertz: 24000 },
});

// LINEAR16 comes back as a WAV, header and all.
function audioOf(reply) {
  if (typeof reply?.audioContent !== "string") throw new Error("Google Cloud sent no audio");
  return wavPcm(Buffer.from(reply.audioContent, "base64"));
}

const speakWith = (text, { voice, label }) =>
  speakPieces(text, { url: SYNTHESIZE, account: "google-cloud", maxBytes: MAX_BYTES, label, body: (piece) => body(voice, piece), audioOf });

function engine(model) {
  return {
    ...shared(model),
    key: "google-cloud",
    jobs: 4,
    // The same text always comes out as the same clip.
    respeaks: false,
    speak: (text, opts) => speakWith(text, opts),
  };
}

module.exports = { engine, body, audioOf };
