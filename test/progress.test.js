const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");
const { Progress, begin, startedFrom } = require("../skills/explaincast/scripts/lib/progress");
const { ffmpeg, shorten } = require("../skills/explaincast/scripts/lib/ffmpeg");

function run(t, { learned, name = "video" } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "explaincast-progress-"));
  const speeds = path.join(dir, "cache", "speeds.json");
  if (learned) {
    fs.mkdirSync(path.dirname(speeds));
    fs.writeFileSync(speeds, JSON.stringify(learned));
  }
  const clock = { ms: Date.parse("2026-12-26T10:00:00Z") };
  const said = [];
  const p = new Progress({ dir, run: name, speeds, from: {}, log: (m) => said.push(m), now: () => clock.ms });
  t.after(() => {
    p.end("stopped");
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const read = () => JSON.parse(fs.readFileSync(path.join(dir, "progress.json"), "utf8"));
  const pass = (s) => {
    clock.ms += s * 1000;
    p.write();
  };
  return { p, dir, speeds, said, read, pass };
}

test("the file says the step, the percentage and the time left of the whole run", (t) => {
  const { p, read, pass, said, dir } = run(t, { learned: { "render.normal": 1.5, "review.normal": 0.25 } });
  p.plan([{ id: "record", ms: 60000 }, { id: "render", units: 60000, key: "render.normal" }, { id: "review", units: 60000, key: "review.normal" }]);
  p.start("record");
  assert.deepStrictEqual({ ...read(), startedAt: 0, updatedAt: 0, pid: 0 }, { run: "video", state: "working", step: "record", label: "recording the screen", number: 1, of: 3, percent: 0, secondsLeft: 165, startedAt: 0, updatedAt: 0, pid: 0 });
  assert.deepStrictEqual(said, [`about 3 min left; ${path.join(dir, "progress.json")} has the step, the percentage and the time left as it goes`]);
  pass(33);
  assert.deepStrictEqual([read().percent, read().secondsLeft], [20, 132]);
  pass(27);
  p.start("render");
  p.at(0);
  pass(30);
  p.at(0.5);
  pass(0);
  assert.deepStrictEqual([read().step, read().number, read().secondsLeft, read().percent], ["render", 2, 45, 67]);
  assert.strictEqual(said.length, 1, "nothing more is printed");
});

test("the percentage never goes back or reaches 100 early, and a step that overruns still has time left", (t) => {
  const { p, read, pass } = run(t);
  p.plan([{ id: "record", ms: 10000 }, { id: "review", ms: 1000 }]);
  p.start("record");
  pass(9);
  const { percent } = read();
  p.start("cards", 30000);
  assert.ok(read().percent >= percent);
  assert.strictEqual(read().of, 3, "a step nobody planned joins the list");
  p.start("review");
  pass(500);
  assert.deepStrictEqual([read().state, read().percent], ["working", 99]);
  assert.ok(read().secondsLeft >= 0);
  p.end("done");
  assert.deepStrictEqual([read().state, read().percent, read().secondsLeft], ["done", 100, 0]);
});

test("a finished run teaches the next one how fast this Mac is, and a failed one does not", (t) => {
  const { p, pass, speeds } = run(t, { learned: { "render.normal": 1 } });
  const steps = [{ id: "render", units: 10000, key: "render.normal" }, { id: "review", units: 10000, key: "review.me" }];
  p.plan(steps);
  p.start("render");
  pass(30);
  p.start("review");
  pass(5);
  p.end("done");
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(speeds, "utf8")), { "render.normal": 2, "review.me": 0.5 });

  const failing = run(t);
  failing.p.plan(steps);
  failing.p.start("render");
  failing.pass(3);
  failing.p.end("failed", new Error("ffmpeg failed (exit 1):\nmore"));
  assert.deepStrictEqual([failing.read().state, failing.read().error], ["failed", "ffmpeg failed (exit 1):"]);
  assert.ok(!fs.existsSync(failing.speeds));
});

test("the file is left alone while a reader counting down by itself would be right", (t) => {
  const { p, read, pass } = run(t);
  p.plan([{ id: "record", ms: 100000 }]);
  p.start("record");
  const { updatedAt } = read();
  pass(5);
  assert.strictEqual(read().updatedAt, updatedAt);
  pass(5);
  assert.notStrictEqual(read().updatedAt, updatedAt, "but never older than ten seconds");
});

test("a run that goes away in the middle leaves the file saying it stopped", (t) => {
  const { dir } = run(t);
  const lib = path.join(__dirname, "../skills/explaincast/scripts/lib/progress.js");
  spawnSync(process.execPath, ["-e", `const { Progress, begin, startedFrom } = require(${JSON.stringify(lib)}); const p = new Progress({ dir: ${JSON.stringify(dir)}, run: "video", log() {} }); p.plan([{ id: "record", ms: 9000 }]); p.start("record"); process.exit(130);`]);
  assert.strictEqual(JSON.parse(fs.readFileSync(path.join(dir, "progress.json"), "utf8")).state, "stopped");
});

test("the last write outlasts a reader that has the file open, as Windows makes it wait", (t) => {
  const { p, read, dir } = run(t);
  p.plan([{ id: "record", ms: 9000 }]);
  p.start("record");
  const { renameSync } = fs;
  let refused = 0;
  t.mock.method(fs, "renameSync", (from, to) => {
    if (refused++ < 3) throw Object.assign(new Error("EPERM: operation not permitted"), { code: "EPERM" });
    return renameSync(from, to);
  });
  p.end("done");
  assert.strictEqual(read().state, "done");
  refused = 0;
  begin(dir, {});
  assert.strictEqual(read().run, "script");
  assert.deepStrictEqual(fs.readdirSync(dir).filter((f) => f.endsWith(".part")), []);
});

test("a long video's command stays under what Windows takes, and ffmpeg still reads all of it", async (t) => {
  const { dir } = run(t);
  const clips = Array.from({ length: 200 }, (_, i) => path.join(dir, "a folder", "audio", `line-${i}-0123456789ab.wav`));
  const graph = clips.map((_, i) => `[${i}]aresample=48000,adelay=${i}|${i}[a${i}]`).join(";").padEnd(200000);
  const { args, cwd, input } = shorten([...clips.flatMap((c) => ["-i", c]), "-filter_complex", graph, "-f", "null", "-"]);
  assert.strictEqual(input, graph);
  assert.strictEqual(cwd, undefined, "a folder that isn't there");
  assert.ok(!args.includes(graph));

  const audio = path.join(dir, "a folder", "audio");
  fs.mkdirSync(audio, { recursive: true });
  const short = shorten([...clips.flatMap((c) => ["-i", c]), "-filter_complex", graph, "-f", "null", "-"]);
  assert.strictEqual(short.cwd, audio);
  assert.ok(short.args.join(" ").length < 32767 / 3, `${short.args.join(" ").length} characters`);

  const picture = path.join(audio, "in.mp4");
  await ffmpeg(["-f", "lavfi", "-i", "testsrc=size=64x64:rate=10:duration=1", picture]);
  const out = path.join(dir, "out.mp4");
  await ffmpeg(["-i", picture, "-i", picture, "-filter_complex", `[0:v][1:v]hstack[v]${" ".repeat(200000)}`, "-map", "[v]", out], { onTime() {} });
  const size = spawnSync("ffprobe", ["-v", "error", "-show_entries", "stream=width", "-of", "csv=p=0", out], { encoding: "utf8" }).stdout.trim();
  assert.strictEqual(size, "128");
  await assert.rejects(ffmpeg(["-i", picture, "-filter_complex", "[0:v]nosuchfilter[v]", "-map", "[v]", out]), /nosuchfilter/);
});

test("ffmpeg says how much it has written, and why it failed", async () => {
  const heard = [];
  await ffmpeg(["-f", "lavfi", "-i", "testsrc=size=320x180:rate=30:duration=4", "-f", "null", "-"], { onTime: (ms) => heard.push(ms) });
  assert.ok(Math.abs(heard.at(-1) - 4000) < 100, `heard ${heard}`);
  await assert.rejects(ffmpeg(["-i", "/nowhere.mp4", "-f", "null", "-"]), /^Error: ffmpeg failed \(exit \d+\):[\s\S]*nowhere\.mp4/);
});

test("a run started from an lpm tab says which, from the folder's first moment on", (t) => {
  const { dir, read, speeds } = run(t);
  const from = startedFrom({ LPM_PROJECT_NAME: "saas-app", LPM_PANE_ID: "t1" });
  begin(dir, from, "2026-12-26T10:00:00.000Z");
  assert.deepStrictEqual(read(), { run: "script", state: "working", label: "writing the script", startedAt: "2026-12-26T10:00:00.000Z", updatedAt: "2026-12-26T10:00:00.000Z", project: "saas-app", tab: "t1" });
  const p = new Progress({ dir, run: "voice", speeds, from });
  p.plan([{ id: "voice", units: 2, key: "voice.local" }]);
  p.start("voice");
  p.end("done");
  assert.deepStrictEqual([read().run, read().state, read().project, read().tab], ["voice", "done", "saas-app", "t1"]);
  assert.deepStrictEqual(startedFrom({}), {});
});
