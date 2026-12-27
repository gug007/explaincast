const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");
const { embed } = require("../skills/explaincast/scripts/lib/embed");

function sample(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "explaincast-embed-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const mp4 = path.join(dir, "a.mp4");
  const srt = path.join(dir, "a.srt");
  execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "testsrc=size=320x180:rate=30:duration=3", "-f", "lavfi", "-i", "sine=duration=3", "-c:v", "libx264", "-preset", "ultrafast", "-c:a", "aac", "-shortest", mp4]);
  fs.writeFileSync(srt, "1\n00:00:00,500 --> 00:00:01,900\nНажмите «Save»,\nthen wait.\n");
  return { dir, mp4, srt };
}
const probe = (mp4) => JSON.parse(execFileSync("ffprobe", ["-v", "error", "-show_entries", "stream=codec_type,codec_tag_string:stream_disposition=default:stream_tags=language:chapter=start_time,end_time:chapter_tags=title", "-of", "json", mp4], { encoding: "utf8" }));
const sum = (mp4, map) => execFileSync("ffmpeg", ["-v", "error", "-i", mp4, "-map", map, "-c", "copy", "-f", "md5", "-"], { encoding: "utf8" });

test("the MP4 carries its captions, switched off, and its chapters, with the picture and sound untouched", (t) => {
  const { dir, mp4, srt } = sample(t);
  const before = [sum(mp4, "0:v"), sum(mp4, "0:a")];
  const chapters = [{ ms: 0, name: "Вступление" }, { ms: 1000, name: "A = B; #2 \\ C" }];
  const entry = embed({ mp4, srt, chapters, totalMs: 3000, language: "ru" });
  assert.deepStrictEqual(entry, { level: "OK", check: "inside the MP4", message: "captions, off until the viewer turns them on, and 2 chapters" });
  const { streams, chapters: found } = probe(mp4);
  const captions = streams.find((s) => s.codec_type === "subtitle");
  assert.deepStrictEqual([captions.disposition.default, captions.tags.language], [0, "rus"]);
  assert.deepStrictEqual(streams.slice(0, 2).map((s) => s.disposition.default), [1, 1]);
  assert.deepStrictEqual(found.map((c) => [Number(c.start_time), Number(c.end_time), c.tags.title]), [[0, 1, "Вступление"], [1, 3, "A = B; #2 \\ C"]]);
  assert.deepStrictEqual([sum(mp4, "0:v"), sum(mp4, "0:a")], before);
  assert.match(execFileSync("ffmpeg", ["-v", "error", "-i", mp4, "-map", "0:s", "-f", "srt", "-"], { encoding: "utf8" }), /00:00:00,500 --> 00:00:01,900\r?\nНажмите «Save»,\r?\nthen wait\./);
  assert.deepStrictEqual(fs.readdirSync(dir).sort(), ["a.mp4", "a.srt"]);
});

test("a video with one chapter carries only captions, in English when no language is known", (t) => {
  const { mp4, srt } = sample(t);
  assert.strictEqual(embed({ mp4, srt, chapters: [{ ms: 0, name: "Intro" }], totalMs: 3000, language: null }).message, "captions, off until the viewer turns them on");
  const { streams, chapters } = probe(mp4);
  assert.deepStrictEqual([streams.length, streams[2].tags.language, chapters.length], [3, "eng", 0]);
  assert.strictEqual(embed({ mp4, srt: null, chapters: null, totalMs: 3000 }), null);
});

test("when it can't be done the MP4 stays as it was, and the report says so", (t) => {
  const { dir, mp4, srt } = sample(t);
  const before = fs.readFileSync(mp4);
  const entry = embed({ mp4, srt: `${srt}.gone`, chapters: null, totalMs: 3000, language: "en" });
  assert.strictEqual(entry.level, "WARN");
  assert.ok(fs.readFileSync(mp4).equals(before));
  assert.deepStrictEqual(fs.readdirSync(dir).sort(), ["a.mp4", "a.srt"]);
});
