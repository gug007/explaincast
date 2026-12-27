const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { beginTake, promote, finishDryTake, takeKey, keptTakeFor, useKeptTake, currentTakeFor } = require("../skills/explaincast/scripts/lib/takes");

const MEDIA = ["record.mkv", "timeline.json"];

// A video folder with a script and one voiced line, removed after the test.
function video(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "explaincast-takes-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const v = { title: "Demo", for: "me", target: { type: "web", file: "page.html" }, music: false, narration: [{ id: "a", text: "Click Save." }] };
  fs.writeFileSync(path.join(dir, "video.json"), JSON.stringify(v));
  fs.writeFileSync(path.join(dir, "beats.js"), "module.exports = { async a(s) {} };\n");
  fs.writeFileSync(path.join(dir, "page.html"), "<p>one</p>");
  fs.mkdirSync(path.join(dir, "audio"));
  fs.writeFileSync(path.join(dir, "audio", "a.wav"), "clip one");
  const lines = [{ id: "a", text: "Click Save.", ms: 1200, wav: path.join(dir, "audio", "a.wav"), words: [{ word: "Click", start: 0, end: 0.3 }, { word: "safe.", start: 0.5, end: 0.8 }] }];
  return { dir, v, lines };
}

// A take run to its end, carrying the key it was recorded for when `key` is
// given; a dry one is then kept, with its capture.
function take(dir, { dry, key, warnings } = {}) {
  const tk = beginTake(dir, { dry });
  tk.stopLog();
  fs.writeFileSync(tk.raw, `capture of ${tk.id}`);
  fs.writeFileSync(tk.timeline, JSON.stringify({ take: tk.id, totalMs: 2000, lines: [], ...(key && { key, ...(dry && { reuse: true }) }), ...(warnings && { warnings }) }));
  if (dry) finishDryTake(tk, { keep: !!key });
  else promote(dir, tk, MEDIA);
  return tk;
}

test("the take key ignores what only the render reads and follows what the recording reads", (t) => {
  const { dir, v, lines } = video(t);
  const key = takeKey(dir, v, lines);
  assert.strictEqual(takeKey(dir, { ...v, music: true, look: { canvas: "#fff" }, zooms: { "a#1": { drop: true } }, youtube: { tags: ["x"] }, title: "Other" }, lines), key);
  assert.notStrictEqual(takeKey(dir, { ...v, for: "public" }, lines), key, "the audience sets the pace");
  assert.strictEqual(takeKey(dir, { ...v, narration: [{ ...v.narration[0], chapter: "Saving" }] }, lines), key, "a chapter is the render's");
  assert.strictEqual(takeKey(dir, { ...v, heard: { sav: "save" }, pronounce: { Click: "klick" } }, lines), key, "entries that move no word");
  assert.strictEqual(takeKey(dir, { ...v, language: "en" }, lines), key, "a language reaches the take only through the transcript");
  assert.notStrictEqual(takeKey(dir, { ...v, heard: { safe: "save" } }, lines), key, "a heard entry that times a word moves the cues");
  assert.notStrictEqual(takeKey(dir, { ...v, pronounce: { Save: "safe" } }, lines), key, "so does a pronounce entry");
  assert.notStrictEqual(takeKey(dir, { ...v, narration: [{ ...v.narration[0], text: "Click Save now." }] }, lines), key);
  assert.notStrictEqual(takeKey(dir, v, [{ ...lines[0], ms: 1300 }]), key);
  fs.writeFileSync(lines[0].wav, "clip two");
  assert.notStrictEqual(takeKey(dir, v, lines), key, "a clip spoken again");
  const now = takeKey(dir, v, lines);
  fs.writeFileSync(path.join(dir, "page.html"), "<p>two</p>");
  assert.notStrictEqual(takeKey(dir, v, lines), now, "an idea's page");
  const then = takeKey(dir, v, lines);
  fs.appendFileSync(path.join(dir, "beats.js"), "// moved\n");
  assert.notStrictEqual(takeKey(dir, v, lines), then);
});

test("a clean dry run kept for the same key is the next take, and only while it is the newest", (t) => {
  const { dir, v, lines } = video(t);
  const key = takeKey(dir, v, lines);
  const dry = take(dir, { dry: true, key });
  assert.strictEqual(keptTakeFor(dir, key)?.id, dry.id);
  assert.strictEqual(keptTakeFor(dir, "something else"), null);
  take(dir, {});
  assert.strictEqual(keptTakeFor(dir, key), null, "a take after it");
});

test("a dry run with warnings, or on estimated lengths, is never kept", (t) => {
  const { dir, v, lines } = video(t);
  const key = takeKey(dir, v, lines);
  take(dir, { dry: true, key, warnings: [{ kind: "cue", message: "late" }] });
  assert.strictEqual(keptTakeFor(dir, key), null);
  const est = take(dir, { dry: true });
  assert.ok(!fs.existsSync(est.raw), "an estimated dry run drops its capture as before");
  assert.strictEqual(keptTakeFor(dir, key), null);
});

test("the dry run used as the take is promoted like a take, and its capture survives being archived later", (t) => {
  const { dir, v, lines } = video(t);
  const key = takeKey(dir, v, lines);
  const dry = take(dir, { dry: true, key });
  const { stopLog } = useKeptTake(dir, keptTakeFor(dir, key), MEDIA);
  stopLog();
  assert.strictEqual(fs.readFileSync(path.join(dir, "record.mkv"), "utf8"), `capture of ${dry.id}`);
  const promoted = JSON.parse(fs.readFileSync(path.join(dir, "timeline.json"), "utf8"));
  assert.strictEqual(promoted.take, dry.id);
  assert.ok(!("reuse" in promoted), "a promoted take is never offered again as a dry run");
  assert.strictEqual(keptTakeFor(dir, key), null, "its capture has moved to the video");
  assert.strictEqual(currentTakeFor(dir, key)?.take, dry.id, "but it is the current take for the same key");
  take(dir, {});
  assert.strictEqual(fs.readFileSync(path.join(dry.folder, "record.mkv"), "utf8"), `capture of ${dry.id}`, "archived back into its folder and kept");
});

test("a kept dry run's capture goes once another take begins", (t) => {
  const { dir, v, lines } = video(t);
  const key = takeKey(dir, v, lines);
  const first = take(dir, { dry: true, key });
  const second = take(dir, { dry: true, key });
  assert.ok(!fs.existsSync(first.raw));
  assert.strictEqual(keptTakeFor(dir, key)?.id, second.id);
});

test("the quality is no part of the key, and a take is reused only where it is good enough", (t) => {
  const { dir, v, lines } = video(t);
  const key = takeKey(dir, v, lines);
  assert.strictEqual(takeKey(dir, { ...v, quality: "low" }, lines), key);
  const low = { density: 2, quick: true };
  const normal = { density: 2, quick: false };
  take(dir, { key });
  assert.ok(currentTakeFor(dir, key, low) && currentTakeFor(dir, key, normal));
  assert.strictEqual(currentTakeFor(dir, key, { density: 3, quick: false }), null, "high records more densely");
  const file = path.join(dir, "timeline.json");
  fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(fs.readFileSync(file, "utf8")), density: 2, quick: { realMs: 500 } }));
  assert.ok(currentTakeFor(dir, key, low));
  assert.strictEqual(currentTakeFor(dir, key, normal), null, "a quick take is only for low");
});

test("the current take renders again while nothing it was recorded from has changed and it had no warnings", (t) => {
  const { dir, v, lines } = video(t);
  const key = takeKey(dir, v, lines);
  assert.strictEqual(currentTakeFor(dir, key), null, "no take yet");
  const first = take(dir, { key });
  assert.strictEqual(currentTakeFor(dir, key)?.take, first.id);
  const chaptered = { ...v, narration: [{ ...v.narration[0], chapter: "Saving" }], music: true };
  assert.strictEqual(currentTakeFor(dir, takeKey(dir, chaptered, lines))?.take, first.id, "a chapter and the music are the render's");
  fs.appendFileSync(path.join(dir, "beats.js"), "// moved\n");
  assert.strictEqual(currentTakeFor(dir, takeKey(dir, v, lines)), null, "a change to the beats");
  take(dir, {});
  assert.strictEqual(currentTakeFor(dir, key), null, "a take recorded before keys were kept");
  const warned = take(dir, { key, warnings: [{ kind: "cue", message: "late" }] });
  assert.strictEqual(JSON.parse(fs.readFileSync(path.join(dir, "timeline.json"), "utf8")).take, warned.id);
  assert.strictEqual(currentTakeFor(dir, key), null, "a take with warnings");
  fs.rmSync(path.join(dir, "record.mkv"));
  take(dir, { key });
  fs.rmSync(path.join(dir, "record.mkv"));
  assert.strictEqual(currentTakeFor(dir, key), null, "a take whose capture is gone");
});

// Windows' answer to moving a file another program has open, for the files
// `held` picks, until the function returned is called.
function hold(t, held) {
  const { renameSync } = fs;
  t.mock.timers.enable({ apis: ["Date"] });
  t.mock.method(Atomics, "wait", (_, __, ___, ms) => t.mock.timers.tick(ms));
  const mocked = t.mock.method(fs, "renameSync", (from, to) => {
    if (held(from)) throw Object.assign(new Error(`EPERM: operation not permitted, rename '${from}'`), { code: "EPERM" });
    return renameSync(from, to);
  });
  return () => mocked.mock.restore();
}

test("a video open in a player keeps the whole current take in place, and the new take waits for the next run", (t) => {
  const { dir, v, lines } = video(t);
  const key = takeKey(dir, v, lines);
  const media = [...MEDIA, "demo.mp4"];
  const first = take(dir, { key: "an earlier script" });
  fs.writeFileSync(path.join(dir, "demo.mp4"), "the first video");
  const release = hold(t, (from) => from.endsWith("demo.mp4"));
  const next = beginTake(dir);
  next.stopLog();
  fs.writeFileSync(next.raw, `capture of ${next.id}`);
  fs.writeFileSync(next.timeline, JSON.stringify({ take: next.id, key, totalMs: 2000, lines: [] }));
  assert.throws(() => promote(dir, next, media), (e) => e.message.includes(next.folder) && e.message.includes("EPERM"));
  assert.strictEqual(fs.readFileSync(path.join(dir, "record.mkv"), "utf8"), `capture of ${first.id}`);
  assert.strictEqual(JSON.parse(fs.readFileSync(path.join(dir, "timeline.json"), "utf8")).take, first.id);
  assert.ok(!fs.existsSync(path.join(first.folder, "record.mkv")), "nothing was left archived");

  release();
  const kept = keptTakeFor(dir, key);
  assert.deepStrictEqual([kept.id, kept.dry], [next.id, false]);
  useKeptTake(dir, kept, media).stopLog();
  assert.strictEqual(fs.readFileSync(path.join(dir, "record.mkv"), "utf8"), `capture of ${next.id}`);
  assert.strictEqual(fs.readFileSync(path.join(first.folder, "demo.mp4"), "utf8"), "the first video");
  assert.strictEqual(keptTakeFor(dir, key), null);
  assert.strictEqual(currentTakeFor(dir, key)?.take, next.id);
});
