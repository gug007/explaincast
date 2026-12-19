// Speech as 16-bit mono PCM: a WAV's samples, raw samples wrapped as a WAV,
// and a line cut into pieces short enough for one request.

function pcmWav(pcm, rate) {
  const data = pcm.length % 2 ? pcm.subarray(0, pcm.length - 1) : pcm;
  const head = Buffer.alloc(44);
  head.write("RIFF", 0);
  head.writeUInt32LE(36 + data.length, 4);
  head.write("WAVEfmt ", 8);
  head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20);
  head.writeUInt16LE(1, 22);
  head.writeUInt32LE(rate, 24);
  head.writeUInt32LE(rate * 2, 28);
  head.writeUInt16LE(2, 32);
  head.writeUInt16LE(16, 34);
  head.write("data", 36);
  head.writeUInt32LE(data.length, 40);
  return Buffer.concat([head, data]);
}

const isWav = (bytes) => bytes.length >= 12 && bytes.toString("latin1", 0, 4) === "RIFF" && bytes.toString("latin1", 8, 12) === "WAVE";

// A streamed WAV can give its data a size past the end, so the data runs to
// whichever comes first.
function wavPcm(wav) {
  if (!isWav(wav)) throw new Error("the audio isn't a WAV");
  let fmt = null;
  for (let at = 12; at + 8 <= wav.length; ) {
    const id = wav.toString("latin1", at, at + 4);
    const size = wav.readUInt32LE(at + 4);
    const body = at + 8;
    if (id === "fmt ") fmt = { format: wav.readUInt16LE(body), channels: wav.readUInt16LE(body + 2), rate: wav.readUInt32LE(body + 4), bits: wav.readUInt16LE(body + 14) };
    if (id === "data") {
      if (!fmt || ![1, 0xfffe].includes(fmt.format) || fmt.channels !== 1 || fmt.bits !== 16) throw new Error("the audio isn't 16-bit mono PCM");
      return { pcm: wav.subarray(body, Math.min(wav.length, body + size)), rate: fmt.rate };
    }
    at = body + size + (size % 2);
  }
  throw new Error("the WAV holds no audio");
}

// The text in pieces of at most `maxBytes` (UTF-8, the unit the providers'
// limits use): whole sentences, as many to a piece as fit, and a sentence
// longer than that cut between characters. Joined, the pieces are the text.
function pieces(text, maxBytes) {
  const size = (s) => Buffer.byteLength(s);
  if (size(text) <= maxBytes) return [text.trim()].filter(Boolean);
  const sentences = text.match(/[^.!?。！？]+[.!?。！？]+["')\]]*\s*|[^.!?。！？]+$/g) || [text];
  const out = [];
  for (const sentence of sentences.flatMap((s) => cut(s, maxBytes, size))) {
    if (out.length && size(out.at(-1) + sentence) <= maxBytes) out[out.length - 1] += sentence;
    else out.push(sentence);
  }
  return out.map((p) => p.trim()).filter(Boolean);
}

function cut(sentence, maxBytes, size) {
  if (size(sentence) <= maxBytes) return [sentence];
  const out = [""];
  for (const ch of sentence) {
    if (size(out.at(-1) + ch) > maxBytes) out.push("");
    out[out.length - 1] += ch;
  }
  return out;
}

module.exports = { pcmWav, wavPcm, isWav, pieces };
