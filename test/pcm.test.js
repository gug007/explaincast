const test = require("node:test");
const assert = require("node:assert");
const { pcmWav, wavPcm, isWav, pieces } = require("../skills/explaincast/scripts/lib/pcm");
const { wav } = require("../skills/explaincast/scripts/lib/local");

test("raw 16-bit PCM is wrapped as a mono WAV at its rate", () => {
  const pcm = Buffer.from([1, 0, 2, 0, 3, 0]);
  const file = pcmWav(pcm, 24000);
  assert.strictEqual(file.length, 44 + 6);
  assert.ok(isWav(file));
  assert.deepStrictEqual([file.readUInt32LE(4), file.readUInt16LE(20), file.readUInt16LE(22), file.readUInt32LE(24), file.readUInt32LE(28), file.readUInt16LE(32), file.readUInt16LE(34), file.readUInt32LE(40)], [42, 1, 1, 24000, 48000, 2, 16, 6]);
  assert.deepStrictEqual(file.subarray(44), pcm);
  assert.strictEqual(pcmWav(Buffer.from([1, 0, 2]), 24000).readUInt32LE(40), 2, "a stray byte is dropped");
});

test("a WAV's samples and rate are read back, past extra chunks and an open-ended data size", () => {
  const plain = wavPcm(wav(new Float32Array([0, 0.5, -0.5]), 16000));
  assert.strictEqual(plain.rate, 16000);
  assert.deepStrictEqual([0, 1, 2].map((i) => plain.pcm.readInt16LE(i * 2)), [0, 16384, -16383]);

  const base = pcmWav(Buffer.from([7, 0, 8, 0]), 24000);
  const list = Buffer.concat([Buffer.from("LIST"), Buffer.from([3, 0, 0, 0]), Buffer.from("abc"), Buffer.from([0])]);
  const withList = Buffer.concat([base.subarray(0, 36), list, base.subarray(36)]);
  assert.deepStrictEqual(wavPcm(withList).pcm, Buffer.from([7, 0, 8, 0]));
  const streamed = Buffer.from(base);
  streamed.writeUInt32LE(0xffffffff, 40);
  assert.deepStrictEqual(wavPcm(streamed).pcm, Buffer.from([7, 0, 8, 0]));

  const stereo = Buffer.from(base);
  stereo.writeUInt16LE(2, 22);
  assert.throws(() => wavPcm(stereo), /16-bit mono/);
  assert.throws(() => wavPcm(Buffer.from("not a wav at all")), /isn't a WAV/);
});

test("a line goes in one piece, or in whole sentences under the byte limit, unchanged when joined", () => {
  assert.deepStrictEqual(pieces("  Open Settings. Then click Save!  ", 100), ["Open Settings. Then click Save!"]);
  assert.deepStrictEqual(pieces("", 100), []);
  assert.deepStrictEqual(pieces("One two three. Four five six? Seven eight nine. Ten.", 32), ["One two three. Four five six?", "Seven eight nine. Ten."]);
  assert.deepStrictEqual(pieces("Version 3.5 is out. It is fast.", 22), ["Version 3.5 is out.", "It is fast."]);
  const long = "x".repeat(25);
  assert.deepStrictEqual(pieces(`${long}. Next.`, 10), ["xxxxxxxxxx", "xxxxxxxxxx", "xxxxx.", "Next."]);
  const japanese = "日本語の文章です。".repeat(20);
  const cut = pieces(japanese, 100);
  assert.ok(cut.every((p) => Buffer.byteLength(p) <= 100));
  assert.strictEqual(cut.join(""), japanese);
});
