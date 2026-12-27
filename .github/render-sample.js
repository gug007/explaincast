// node .github/render-sample.js [<output folder>]
// Records and renders sample-video, whose one line is already voiced, with the
// code in this checkout, and exits 1 when the video or its report is wrong.
// It calls make.js, since take.js would first download the local voice.
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");

const MAKE = path.join(__dirname, "../skills/explaincast/scripts/lib/make.js");
const root = path.resolve(process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), "explaincast-sample-")));
const dir = path.join(root, "sample-video");
fs.rmSync(dir, { recursive: true, force: true });
fs.cpSync(path.join(__dirname, "sample-video"), dir, { recursive: true });

const run = spawnSync(process.execPath, [MAKE, dir], { stdio: "inherit", env: { ...process.env, EXPLAINCAST_DIR: root } });
if (run.status !== 0) {
  console.error(`\nmake.js ended with ${run.signal || `exit ${run.status}`}, so there is no video`);
  process.exit(1);
}

const problems = [];
const report = JSON.parse(fs.readFileSync(path.join(dir, "qa/report.json"), "utf8"));
for (const c of report.checks) {
  if (c.level === "FAIL") problems.push(`${c.check}: ${c.message}`);
  if (c.level === "WARN") console.log(`warning, not a failure here: ${c.check}: ${c.message}`);
}

const mp4 = path.join(dir, "sample-video.mp4");
const probe = JSON.parse(spawnSync("ffprobe", ["-v", "error", "-show_entries", "stream=codec_type,width,height:stream_disposition=default:format=duration:chapter=id", "-of", "json", mp4], { encoding: "utf8" }).stdout);
const picture = probe.streams.find((s) => s.codec_type === "video");
const seconds = Number(probe.format.duration);
if (picture?.width !== 2560 || picture?.height !== 1440) problems.push(`the picture is ${picture?.width}x${picture?.height}, not 2560x1440`);
if (!probe.streams.some((s) => s.codec_type === "audio")) problems.push("the MP4 has no sound");
const inside = probe.streams.find((s) => s.codec_type === "subtitle");
if (!inside) problems.push("the MP4 has no captions inside");
else if (inside.disposition.default) problems.push("the MP4's captions are on by default");
if (probe.chapters.length !== 2) problems.push(`the MP4 has ${probe.chapters.length} chapters, not 2`);
if (!(seconds > 4 && seconds < 20)) problems.push(`the MP4 runs ${seconds} s`);

const { narration } = JSON.parse(fs.readFileSync(path.join(dir, "video.json"), "utf8"));
const said = narration.map((l) => l.text).filter(Boolean).join(" ");
const captions = fs.readFileSync(path.join(dir, "sample-video.srt"), "utf8").split(/\r?\n/).filter((l) => l && !/^\d+$/.test(l) && !l.includes("-->")).join(" ");
if (captions !== said) problems.push(`the captions say "${captions}", not "${said}"`);

if (problems.length) {
  console.error(`\nthe sample video is wrong:\n  ${problems.join("\n  ")}`);
  process.exit(1);
}
console.log(`\nthe sample video is right: ${seconds.toFixed(1)} s, with sound and captions -> ${mp4}`);
