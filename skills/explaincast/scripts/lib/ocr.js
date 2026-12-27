// Reads the text in the take's frames, for the checks (qa.js) and the thumbnail
// (coverpick.js), on this computer: macOS's own text recognition on a Mac
// (vision.js), Tesseract anywhere else.
const { spawnSync } = require("child_process");
const { MAC } = require("./platform");
const { helper } = require("./helpers");
const tesseract = require("./tesseract");
const vision = require("./vision");

const FILES_AT_ONCE = 40;

// `terms` are the names that will be looked for (identity.js namesToFind).
// Returns what it did, or null when there was nothing to do.
function setupOcr({ language, terms } = {}, log = () => {}) {
  if (MAC) {
    helper("ocr");
    return null;
  }
  if (tesseract.ready(language, terms)) return null;
  log("installing text recognition (tesseract.js), once");
  tesseract.setup(language, terms);
  return "installed text recognition";
}

const { unreadable, commandFor } = MAC ? vision : tesseract;

// The text in each image, by its path: everything it says, and `terms` read in
// their own languages.
function readText(files, { language, terms } = {}) {
  const [program, ...args] = commandFor(language, terms);
  const text = new Map();
  for (let i = 0; i < files.length; i += FILES_AT_ONCE) {
    const r = spawnSync(program, [...args, ...files.slice(i, i + FILES_AT_ONCE)], { encoding: "utf8", maxBuffer: 1 << 26, windowsHide: true });
    if (r.status !== 0) throw new Error(`text recognition failed (${r.status ?? r.signal ?? r.error?.code}): ${(r.stderr || "").slice(-200)}`);
    for (const line of r.stdout.split(/\r?\n/)) {
      const [file, ...rest] = line.split("\t");
      if (!file) continue;
      text.set(file, `${text.get(file) || ""}\n${rest.join("\t")}`);
    }
  }
  return text;
}

module.exports = { readText, unreadable, setupOcr };
