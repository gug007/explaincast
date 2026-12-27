const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");
const { homeEnv } = require("./home");
const { CORE } = require("../skills/explaincast/scripts/lib/browser");

const MAKE = path.join(__dirname, "../skills/explaincast/scripts/lib/make.js");

// Runs make.js on `video` in a home of its own, with a network that only says
// what it was asked for and ends the run.
function make(t, video, ...flags) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "explaincast-make-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const offline = path.join(root, "offline.js");
  fs.writeFileSync(offline, 'global.fetch = (url) => { console.log("SENT", String(url)); process.exit(9); };\nglobal.WebSocket = class { constructor(url) { global.fetch(url); } };\n');
  const dir = path.join(root, "video");
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, "video.json"), JSON.stringify(video));
  const env = { ...homeEnv(root), PLAYWRIGHT_CORE: CORE, EXPLAINCAST_DIR: root, OPENAI_API_KEY: "sk-test" };
  const { status, stdout, stderr } = spawnSync(process.execPath, ["--require", offline, MAKE, dir, ...flags], { env, encoding: "utf8" });
  return { status, out: stdout + stderr };
}

test("video.json \"hide\" reaches the voice: a run with a hidden name sends nothing", (t) => {
  const video = { title: "T", for: "me", voice: "openai", target: { type: "web", url: "https://example.com" }, narration: [{ id: "a", text: "Open Acme now." }] };
  const open = make(t, video, "--speak-only");
  assert.match(open.out, /SENT \w+:\/\/api\.openai\.com/, "with nothing hidden the line goes out");
  const hidden = make(t, { ...video, hide: ["Acme"] }, "--speak-only");
  assert.match(hidden.out, /nothing was sent to OpenAI[\s\S]*line "a": "Acme"/);
  assert.doesNotMatch(hidden.out, /SENT/);
  assert.strictEqual(hidden.status, 1);
});
