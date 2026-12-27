// Text recognition on Linux and Windows: Tesseract, which comes with the
// languages it reads from npm, once, into the user's cache.
const fs = require("fs");
const os = require("os");
const path = require("path");
const { CACHE } = require("./platform");
const { threeLetters } = require("./language");
const { languageFor, isMixed, piecesOf } = require("./alphabets");
const { move } = require("./files");
const npm = require("./npm");

const HOME = path.join(CACHE, "ocr");
const ENGINE = { "tesseract.js": "7.0.0" };
const DATA = { scope: "@tesseract.js-data", version: "1.0.0", folder: "4.0.0_best_int" };
// Each reader holds about 200 MB.
const MOST_READERS = 4;

// Where Tesseract calls a language something else.
const OWN_NAMES = { nob: "nor", zho: "chi_sim" };
// Every screen is read for English and the language it is narrated in, then
// again in the language of each of `terms`, the names looked for on it, that
// isn't plain English. That language reads alone, as English beside it takes
// words for its own: "Jürgen" comes back as "Jurgen", "Němec" as "Némec" and
// "Тарас" as "Tapac".
function readingsFor(language, terms = []) {
  const spoken = threeLetters(language);
  const readings = [["eng", OWN_NAMES[spoken] || spoken]];
  for (const piece of terms.flatMap(piecesOf)) {
    const own = languageFor(piece);
    if (own) readings.push([isMixed(piece) && "eng", own]);
  }
  return [...new Set(readings.map((names) => [...new Set(names.filter(Boolean))].join("+")))];
}
const namesFor = (language, terms) => [...new Set(readingsFor(language, terms).flatMap((names) => names.split("+")))];
// The terms with a letter that no language here knows.
const unreadable = (terms) => terms.filter((term) => piecesOf(term).some((piece) => languageFor(piece) === undefined));

// Tesseract takes its languages from one folder, and npm puts each in its own.
const LANGUAGES = path.join(HOME, "languages");
const dataFile = (name) => `${name}.traineddata.gz`;
function kept() {
  const files = fs.existsSync(LANGUAGES) ? fs.readdirSync(LANGUAGES) : [];
  return files.map((file) => file.split(".")[0]).filter((name, i) => files[i] === dataFile(name));
}

const ready = (language, terms) => npm.installed(HOME, ENGINE) && namesFor(language, terms).every((name) => kept().includes(name));

// A copy cut short never has the name of a whole one.
function keep(name) {
  const file = path.join(LANGUAGES, dataFile(name));
  const part = `${file}.${process.pid}.part`;
  try {
    fs.copyFileSync(path.join(HOME, "node_modules", DATA.scope, name, DATA.folder, dataFile(name)), part);
    move(part, file);
  } finally {
    fs.rmSync(part, { force: true });
  }
}

// The languages already there stay when another is added.
function setup(language, terms) {
  const names = [...new Set([...namesFor(language, terms), ...kept()])];
  npm.install(HOME, { ...ENGINE, ...Object.fromEntries(names.map((name) => [`${DATA.scope}/${name}`, DATA.version])) });
  fs.mkdirSync(LANGUAGES, { recursive: true });
  names.forEach(keep);
}

// The text in each file, in their order, read by a few workers at a time.
async function recognize(names, files) {
  const { createWorker } = require(require.resolve("tesseract.js", { paths: [HOME] }));
  const texts = new Array(files.length);
  const queue = files.entries();
  const reader = async () => {
    const worker = await createWorker(names, 1, { langPath: LANGUAGES, cacheMethod: "none", errorHandler: () => {} });
    for (const [i, file] of queue) texts[i] = (await worker.recognize(file)).data.text;
    await worker.terminate();
  };
  const readers = Math.max(1, Math.min(MOST_READERS, files.length, Math.floor(os.availableParallelism() / 2)));
  await Promise.all(Array.from({ length: readers }, reader));
  return texts;
}

const commandFor = (language, terms) => [process.execPath, __filename, readingsFor(language, terms).join(",")];

// node tesseract.js <names>[,<names>...] <image>...: what ocr.swift prints on a
// Mac, a line of "<image>\t<text>" for each line of text, of every reading.
async function main([readings, ...files]) {
  // Tesseract would wait for a file that isn't there for good.
  const lacks = readings.split(/[+,]/).filter((name) => !kept().includes(name));
  if (lacks.length) throw new Error(`the data for ${lacks.join(", ")} is not installed; take.js installs it`);
  for (const names of readings.split(",")) {
    const texts = await recognize(names, files);
    const lines = files.flatMap((file, i) => texts[i].split("\n").filter((line) => line.trim()).map((line) => `${file}\t${line}\n`));
    fs.writeSync(1, lines.join(""));
  }
}

if (require.main === module) {
  main(process.argv.slice(2)).catch((e) => {
    console.error(e.message || e);
    process.exit(1);
  });
}

module.exports = { namesFor, readingsFor, unreadable, ready, setup, commandFor };
