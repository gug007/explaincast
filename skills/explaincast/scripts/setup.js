#!/usr/bin/env node
// setup.js --check: prints which of the parts explaincast installs for itself on
//   Linux and Windows are here, as JSON:
//   { "ffmpeg": true, "chromium": false, "reader": false, "voice": true }
// setup.js <part>...: installs those parts, or with none named all it lacks.
// A run installs what it needs by itself (preflight.js); this has it ready
// ahead, as an app that makes videos wants it.
const ffmpeg = require("./lib/ownffmpeg");
const chromium = require("./lib/chromium");
const tesseract = require("./lib/tesseract");
const { setupOcr } = require("./lib/ocr");
const { MAC } = require("./lib/platform");
const local = require("./lib/local");

async function installChromium(log) {
  const { core, lacks } = chromium.setupChromium(log);
  if (!lacks) return;
  if (!chromium.installSystemParts(core) || !chromium.chromiumReady()) throw new Error(`This system lacks ${lacks}`);
}

const PARTS = {
  ffmpeg: { ready: ffmpeg.ffmpegWorks, install: ffmpeg.setupFfmpeg },
  chromium: { ready: chromium.chromiumReady, install: installChromium },
  reader: { ready: () => tesseract.ready(null), install: (log) => setupOcr({}, log) },
  voice: { ready: local.ready, install: local.setup },
};

function check() {
  const ready = Object.entries(PARTS).map(([name, part]) => [name, part.ready()]);
  console.log(JSON.stringify(Object.fromEntries(ready)));
}

// A part that fails leaves the others to be installed, and is named at the end.
async function install(names, parts = PARTS) {
  const unknown = names.filter((name) => !Object.hasOwn(parts, name));
  if (unknown.length) throw new Error(`no part called ${unknown.join(", ")} (${Object.keys(parts).join(", ")})`);
  const failed = [];
  for (const [name, part] of Object.entries(parts)) {
    try {
      if (names.length ? names.includes(name) : !part.ready()) await part.install((line) => console.log(line));
    } catch (e) {
      failed.push(`${name}: ${e.message}`);
    }
  }
  if (failed.length) throw new Error(failed.join("\n"));
}

async function main(args) {
  if (MAC) throw new Error("on a Mac, take.sh sets up what it can and names the rest");
  ffmpeg.useOwnFfmpeg();
  if (args[0] === "--check") check();
  else await install(args);
}

if (require.main === module) {
  main(process.argv.slice(2)).catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
  });
}

module.exports = { install };
