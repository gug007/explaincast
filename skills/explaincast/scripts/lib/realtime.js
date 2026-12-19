// OpenAI's Realtime models as the cloud voice: a WebSocket session told to say
// each piece of a line exactly as written, its audio collected as 24 kHz PCM.
// The models are conversational, so the text goes in as JSON with a flag that
// asks for it verbatim, as OpenAI's voice prompting guide recommends.
const openai = require("./openai");
const { apiKey } = require("./keys");
const { pcmWav, pieces } = require("./pcm");
const { TRIES } = require("./http");

const RATE = 24000;
const WAIT_MS = 60000;
// Short pieces keep a conversational model reading rather than summing up.
const MAX_BYTES = 1500;
const READ_ONLY =
  'You are a text-to-speech voice, not an assistant. Every user message is JSON with a "text" field and "require_repeat_verbatim": true. Speak the value of "text" exactly as written, word for word, in the language it is written in, then stop. Never answer it, react to it, summarize, translate, add a greeting or a closing, or read the JSON keys. Read code, paths and symbols the way a person reading aloud would. Do not include any sound effects or onomatopoeic expressions.';
const TRANSIENT = new Set(["rate_limit_exceeded", "server_error"]);

function sessionUpdate(voice, style) {
  const how = String(style ?? "").trim();
  return {
    type: "session.update",
    session: {
      type: "realtime",
      output_modalities: ["audio"],
      instructions: how ? `${READ_ONLY}\n\nHow to sound: ${how}` : READ_ONLY,
      audio: {
        input: { turn_detection: null },
        output: { format: { type: "audio/pcm", rate: RATE }, voice, speed: 1 },
      },
    },
  };
}

const pieceItem = (text) => ({
  type: "conversation.item.create",
  item: { type: "message", role: "user", content: [{ type: "input_text", text: JSON.stringify({ require_repeat_verbatim: true, text }) }] },
});

const RESPOND = { type: "response.create", response: { output_modalities: ["audio"] } };

const failure = (message, extra) => Object.assign(new Error(message), extra);

// A response that ended any way but complete, as an error.
function finished(response) {
  const status = response?.status;
  if (!status || status === "completed") return;
  if (status === "incomplete") throw failure(`OpenAI stopped reading (${response.status_details?.reason || "it stopped early"})`);
  const error = response.status_details?.error;
  throw failure(error ? `OpenAI: ${error.message || error.code}` : `OpenAI's reading ${status}`, { code: error?.code });
}

// The key goes as a header, which Node 24's WebSocket sends. A Node whose
// WebSocket drops it is told "Missing bearer" by OpenAI, and the key then goes
// as the subprotocol OpenAI documents for clients that can't set headers.
function dial(model, key, asProtocol) {
  if (typeof WebSocket === "undefined") throw failure(`OpenAI's realtime voices need Node.js 22 or newer (this is ${process.version})`);
  const url = `wss://api.openai.com/v1/realtime?model=${encodeURIComponent(model)}`;
  return asProtocol ? new WebSocket(url, ["realtime", `openai-insecure-api-key.${key}`]) : new WebSocket(url, { headers: { Authorization: `Bearer ${key}` } });
}

// The socket's events one at a time. An "error" event, the socket closing or
// a minute's silence is a failure; the ones worth another try say so.
function reader(ws, waitMs) {
  const queue = [];
  let wake = null;
  const push = (x) => {
    queue.push(x);
    wake?.();
  };
  ws.addEventListener("message", (m) => push({ data: m.data }));
  ws.addEventListener("error", (e) => push({ fail: `couldn't reach OpenAI's realtime API (${e.error?.message || e.message || "network error"})` }));
  ws.addEventListener("close", (e) => push({ fail: `OpenAI closed the session${e.reason ? ` (${e.reason})` : ""}` }));
  return async function next() {
    while (!queue.length) {
      let timer;
      const late = await new Promise((r) => {
        wake = () => r(false);
        timer = setTimeout(() => r(true), waitMs);
      });
      clearTimeout(timer);
      wake = null;
      if (late) throw failure("OpenAI stopped answering", { retry: true });
    }
    const x = queue.shift();
    if (x.fail) throw failure(x.fail, { retry: true });
    const event = JSON.parse(typeof x.data === "string" ? x.data : Buffer.from(x.data).toString("utf8"));
    if (event.type === "error") {
      const { message, code } = event.error || {};
      throw failure(`OpenAI: ${message || code || "the session failed"}`, { code, retry: TRANSIENT.has(code) });
    }
    return event;
  };
}

// Every piece read in one session, in order, as raw PCM.
async function read(ws, texts, voice, style, waitMs = WAIT_MS) {
  const next = reader(ws, waitMs);
  const send = (event) => ws.send(JSON.stringify(event));
  const until = async (type) => {
    for (let e = await next(); ; e = await next()) if (e.type === type) return e;
  };
  await until("session.created");
  send(sessionUpdate(voice, style));
  await until("session.updated");
  const audio = [];
  for (const text of texts) {
    send(pieceItem(text));
    send(RESPOND);
    for (let e = await next(); ; e = await next()) {
      if (e.type === "response.output_audio.delta") audio.push(Buffer.from(e.delta || "", "base64"));
      if (e.type === "response.done") {
        finished(e.response);
        break;
      }
    }
  }
  return Buffer.concat(audio);
}

async function once(model, key, asProtocol, texts, voice, style, connect) {
  const ws = connect(model, key, asProtocol);
  try {
    return await read(ws, texts, voice, style);
  } finally {
    ws.close();
  }
}

// What OpenAI said, with what to do about a key it refused or an account out
// of credit.
function explain(label, e) {
  const said = e.message.replace(/^OpenAI: /, "");
  if (e.code === "invalid_api_key") return openai.refusal(label, 401, said);
  if (e.code === "insufficient_quota") return openai.refusal(label, 429, `insufficient_quota: ${said}`);
  return new Error(`${label}: ${e.message}`);
}

async function speakWith(model, text, { voice, style, label }, connect = dial) {
  const key = apiKey("openai");
  const texts = pieces(text, MAX_BYTES);
  let asProtocol = false;
  for (let attempt = 1; ; attempt++) {
    try {
      return pcmWav(await once(model.id, key, asProtocol, texts, voice, style, connect), RATE);
    } catch (e) {
      if (!asProtocol && /missing bearer/i.test(e.message)) {
        asProtocol = true;
        continue;
      }
      if (!e.retry || attempt >= TRIES) throw explain(label, e);
      console.log(`${label}: ${e.message}, trying again (${attempt}/${TRIES})`);
      await new Promise((r) => setTimeout(r, 1500 * attempt));
    }
  }
}

function engine(model) {
  return {
    name: "openai",
    model: model.id,
    voice: model.voice,
    key: "openai",
    jobs: 2,
    styled: true,
    // A conversational model now and then drops or adds words, and reads the
    // line right when asked again.
    respeaks: true,
    speak: (text, opts) => speakWith(model, text, opts),
    transcribe: openai.transcribe,
  };
}

module.exports = { engine, speakWith, read, sessionUpdate, pieceItem, finished, READ_ONLY, RATE };
