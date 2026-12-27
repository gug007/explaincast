// node preflight.js [<video folder>] [flags], run by take.js before make.js.
// Sets up what it can (Chromium, the music bed, text recognition, the local
// voice, and off a Mac Playwright and ffmpeg) and lists the rest with the step
// that fixes it, exiting 1.
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");
const { DEFAULT_BED } = require("./mix");
const { parseCli, videoDir } = require("./cli");
const { lintDir } = require("./lint");
const { helper } = require("./helpers");
const { MAC, MACHINE, VIDEOS, onPath } = require("./platform");
const { setupFfmpeg } = require("./ownffmpeg");
const { setupChromium } = require("./chromium");
const { setupOcr } = require("./ocr");
const { languageOf } = require("./language");
const { identity, namesToFind } = require("./identity");
const { audienceOf } = require("./audience");
const { narratorOf } = require("./voice");
const local = require("./local");
const { keySteps, hasKey } = require("./keys");

let cli;
try {
  cli = parseCli(process.argv.slice(2), { script: "preflight.js", positional: "optional" });
} catch (e) {
  console.error(`preflight: ${e.message}`);
  process.exit(2);
}
const { o } = cli;
const dir = cli.video ? videoDir(cli.video, VIDEOS) : null;
const videoFile = dir && path.join(dir, "video.json");
const video = videoFile && fs.existsSync(videoFile) ? JSON.parse(fs.readFileSync(videoFile, "utf8")) : {};
const muxOnly = !!o["mux-only"];
const audio = !o["no-audio"] && !o.check;
const windowTake = !muxOnly && video.target?.type === "window";

const done = [];
const missing = [];
const notes = [];
const run = (cmd, argv, opts = {}) => spawnSync(cmd, argv, { encoding: "utf8", ...opts });
const say = (m) => console.log(`preflight: ${m}`);
const host = process.env.__CFBundleIdentifier || process.env.TERM_PROGRAM || "the terminal app";

// Sets a part up and notes what that did, or lists it as missing.
async function setUp(part, install) {
  try {
    const did = await install(say);
    if (did) done.push(did);
  } catch (e) {
    missing.push(`${part}: ${e.message}`);
  }
}

const hasXcodeTools = () => run("xcode-select", ["-p"]).status === 0;

function macTools() {
  for (const bin of ["ffmpeg", "ffprobe"]) if (!onPath(bin)) missing.push(`${bin}: brew install ffmpeg`);
  if (onPath("ffmpeg") && !run("ffmpeg", ["-hide_banner", "-encoders"]).stdout.includes("libx264")) missing.push("ffmpeg without libx264: brew reinstall ffmpeg");
  if (!hasXcodeTools()) missing.push("Xcode Command Line Tools: xcode-select --install");
}

async function tools() {
  if (MAC) return macTools();
  if (windowTake) missing.push("a Mac: a desktop app is recorded there only; on this computer use a web target");
  await setUp("ffmpeg", setupFfmpeg);
}

function chromium() {
  try {
    const { did, lacks } = setupChromium(say);
    done.push(...did);
    if (lacks) missing.push(lacks);
  } catch (e) {
    missing.push(e.message);
  }
}

async function music() {
  if (!audio || !dir) return;
  const wants = video.music ?? (video.target ? audienceOf(video).music : false);
  if (wants === false) return;
  const file = typeof wants === "string" ? path.resolve(dir, wants) : DEFAULT_BED;
  if (fs.existsSync(file)) return;
  if (file !== DEFAULT_BED) return missing.push(`the music bed ${file} (or "music": false in video.json)`);
  const manifest = JSON.parse(fs.readFileSync(path.join(path.dirname(DEFAULT_BED), "tracks.json"), "utf8"));
  const track = manifest.tracks[path.basename(DEFAULT_BED)];
  try {
    const res = await fetch(track.url, { signal: AbortSignal.timeout(60000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    fs.writeFileSync(`${DEFAULT_BED}.part`, Buffer.from(await res.arrayBuffer()));
    fs.renameSync(`${DEFAULT_BED}.part`, DEFAULT_BED);
    done.push(`downloaded the music bed, "${track.title}" by ${track.artist} (Mixkit)`);
  } catch (e) {
    missing.push(`the music bed: download ${track.url} to ${DEFAULT_BED} (${e.message})`);
  }
}

const A_KEY = { openai: "an OpenAI API key", gemini: "a Gemini API key", "google-cloud": "a Google Cloud API key" };

async function voice() {
  if (!audio || muxOnly) return;
  let narrator;
  try {
    narrator = narratorOf({ voice: video.voice, audioDir: dir && path.join(dir, "audio"), respeak: !!o.respeak });
  } catch (e) {
    return missing.push(video.voice ? `video.json ${e.message}` : e.message);
  }
  const { engine } = narrator;
  if (engine.key && !hasKey(engine.key)) {
    missing.push(`${A_KEY[engine.key]}, for the cloud voice ${engine.model} (or "voice": "local" in video.json, which needs none):\n${keySteps(engine.key)}`);
  }
  if (engine !== local && (engine.key === "openai" || hasKey("openai"))) return;
  try {
    done.push(...(await local.setup(say)));
    if (engine !== local) notes.push(`the Google voice's words are timed on this ${MACHINE} by the local voice's Whisper, which hears English only; an OpenAI API key times them in any language`);
  } catch (e) {
    missing.push(engine === local ? `the local voice: ${e.message}` : `an OpenAI API key or the local voice, to time the Google voice's words: the local voice couldn't be set up (${e.message})\n${keySteps("openai")}`);
  }
}

function script() {
  if (!dir || muxOnly || o["speak-only"]) return;
  if (!fs.existsSync(videoFile)) return missing.push(videoFile);
  const { errors, warnings } = lintDir(dir);
  for (const e of errors) missing.push(`${path.basename(dir)}: ${e}`);
  for (const w of warnings) notes.push(`${path.basename(dir)}: ${w}`);
}

// The reader of the finished video's screen. On a Mac it takes seconds to build,
// so every run has it; anywhere else it is a download, left for a run that
// renders.
async function reader() {
  const renders = dir && video.target && audio && !o["speak-only"];
  if (MAC ? !hasXcodeTools() : !renders) return;
  const terms = MAC ? [] : namesToFind(identity(), video.hide);
  await setUp("text recognition, for the checks", (log) => setupOcr({ language: languageOf(video), terms }, log));
}

function windowHelpers() {
  if (!MAC || !windowTake || !hasXcodeTools()) return;
  for (const name of ["appcap", "winat", "winplace", "ocrbox"]) {
    try {
      helper(name);
    } catch (e) {
      missing.push(e.message);
    }
  }
}

// Asking shows macOS's prompt and adds the app to the list in System Settings.
const PERMISSIONS = `import CoreGraphics
import ApplicationServices
let screen = CGPreflightScreenCaptureAccess()
let ax = AXIsProcessTrusted()
if !screen { _ = CGRequestScreenCaptureAccess() }
if !ax { _ = AXIsProcessTrustedWithOptions([kAXTrustedCheckOptionPrompt.takeUnretainedValue() as String: true] as CFDictionary) }
let session = CGSessionCopyCurrentDictionary() as? [String: Any]
let locked = (session?["CGSSessionScreenIsLocked"] as? Bool) ?? false
print(screen, ax, locked)`;

function permissions() {
  if (!MAC || !windowTake) return;
  if (!onPath("cliclick")) missing.push("cliclick, for the real pointer and typing: brew install cliclick");
  const settings = (pane) => `open "x-apple.systempreferences:com.apple.preference.security?${pane}"`;
  const [screen, ax, locked] = (run("swift", ["-e", PERMISSIONS], { timeout: 60000 }).stdout || "").trim().split(" ");
  if (locked === "true") missing.push("the screen is locked, and a locked screen records as black");
  if (screen === "false") missing.push(`Screen Recording for ${host}: ${settings("Privacy_ScreenCapture")}, then restart ${host}`);
  if (ax === "false") missing.push(`Accessibility for ${host}: ${settings("Privacy_Accessibility")}`);
  if (run("osascript", ["-e", 'tell application "System Events" to get name'], { timeout: 60000 }).status !== 0) {
    missing.push(`Automation for ${host} to control System Events: ${settings("Privacy_Automation")}`);
  }
}

async function main() {
  await tools();
  chromium();
  await music();
  await voice();
  script();
  await reader();
  windowHelpers();
  permissions();
  for (const d of done) console.log(`preflight: ${d}`);
  for (const n of notes) console.log(`preflight: note: ${n}`);
  if (missing.length) {
    console.log("preflight: missing, fix these and run it again:");
    for (const m of missing) console.log(`  - ${m}`);
    process.exit(1);
  }
  console.log("preflight: ok");
}

main().catch((e) => {
  console.error(`preflight: ${e.stack || e}`);
  process.exit(1);
});
