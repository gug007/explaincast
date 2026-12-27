const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync, execFileSync } = require("child_process");
const { homeEnv, configIn } = require("./home");
const { termsOf, hostNames } = require("../skills/explaincast/scripts/lib/identity");
const { screenHits } = require("../skills/explaincast/scripts/lib/qa");

const SCRIPTS = path.join(__dirname, "../skills/explaincast/scripts");
const MAC = process.platform === "darwin";

function tmpRoot(t) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "explaincast-platform-")));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}
// What `code` prints in a home of its own.
const inHome = (root, code, env = {}) => execFileSync(process.execPath, ["-e", code], { cwd: SCRIPTS, env: { ...homeEnv(root), EXPLAINCAST_DIR: "", ...env }, encoding: "utf8" }).trim();

test("settings, cache and videos sit where each system keeps them", (t) => {
  const root = tmpRoot(t);
  const at = JSON.parse(inHome(root, 'const { CACHE, CONFIG, VIDEOS } = require("./lib/platform"); console.log(JSON.stringify({ CACHE, CONFIG, VIDEOS }))'));
  const cache = { darwin: ["Library", "Caches"], win32: ["AppData", "Local"] }[process.platform] || [".cache"];
  assert.deepStrictEqual(at, { CACHE: path.join(root, ...cache, "explaincast"), CONFIG: configIn(root), VIDEOS: path.join(root, MAC ? "Movies" : "Videos", "explaincast") });
  assert.strictEqual(inHome(root, 'console.log(require("./lib/platform").VIDEOS)', { EXPLAINCAST_DIR: root }), root);
});

test("key.js keeps a key only the user can read, and refuses what is no key", { skip: process.platform !== "linux" }, (t) => {
  const root = tmpRoot(t);
  const save = (account, input) => spawnSync(process.execPath, [path.join(SCRIPTS, "key.js"), account], { env: homeEnv(root), input, encoding: "utf8" });
  const key = "sk-test-0123456789abcdefghij";
  const saved = save("openai", `\u001b[200~${key}\u001b[201~\n`);
  assert.strictEqual(saved.status, 0, saved.stderr);
  assert.ok(!`${saved.stdout}${saved.stderr}`.includes(key), "the key is never printed");
  const file = path.join(configIn(root), "keys", "openai");
  assert.strictEqual(fs.statSync(file).mode & 0o777, 0o600);
  assert.strictEqual(inHome(root, 'console.log(require("./lib/keys").apiKey("openai"))', { OPENAI_API_KEY: "" }), key);
  assert.match(save("gemini", "not a key\n").stderr, /doesn't look like an API key/);
  assert.match(save("elsewhere", "").stderr, /usage: key\.js openai\|gemini\|google-cloud/);
});

test("the languages text recognition reads are English and the narration's", () => {
  const { namesFor } = require("../skills/explaincast/scripts/lib/tesseract");
  assert.deepStrictEqual(namesFor(null), ["eng"]);
  assert.deepStrictEqual(namesFor("en"), ["eng"]);
  assert.deepStrictEqual(namesFor("uk"), ["eng", "ukr"]);
  assert.deepStrictEqual(namesFor("zh"), ["eng", "chi_sim"]);
});

test("a name that isn't plain English is read in its own language, alone", () => {
  const { readingsFor, unreadable } = require("../skills/explaincast/scripts/lib/tesseract");
  assert.deepStrictEqual(readingsFor("en", ["Project Falcon", "anna@example.com"]), ["eng"]);
  assert.deepStrictEqual(readingsFor("en", ["Иван Петров", "Юлія", "Пётр"]), ["eng", "rus", "ukr"]);
  assert.deepStrictEqual(readingsFor("uk", ["Тарас Кос"]), ["eng+ukr", "rus"]);
  assert.deepStrictEqual(readingsFor("de", ["Jürgen Müller", "Łukasz"]), ["eng+deu", "deu", "pol"], "English beside it would take the accents off");
  assert.deepStrictEqual(readingsFor(null, ["张伟", "張偉", "沢村", "김민준"]), ["eng", "chi_sim", "chi_tra", "jpn", "kor"]);
  assert.deepStrictEqual(readingsFor("en", ["Проект Falcon", "腾讯QQ"]), ["eng", "rus", "eng+chi_sim"], "a word of two alphabets needs both");
  assert.deepStrictEqual(readingsFor("en", ["Jørgen Müller"]), ["eng", "dan", "deu"], "and a name of two languages each");
  assert.deepStrictEqual(unreadable(["Иван", "Falcon", "Müller", "ᐃᓄᒃ", "Falcon ᐃᓄᒃ"]), ["ᐃᓄᒃ", "Falcon ᐃᓄᒃ"]);
});

test("Tesseract says which language it lacks instead of waiting for it", (t) => {
  const r = spawnSync(process.execPath, [path.join(SCRIPTS, "lib/tesseract.js"), "eng,rus", "nothing.jpg"], { env: homeEnv(tmpRoot(t)), encoding: "utf8", timeout: 20000 });
  assert.strictEqual(r.status, 1);
  assert.match(r.stderr, /the data for eng, rus is not installed/);
});

test("a Mac reads names in the alphabets it has, and says which it doesn't", { skip: !MAC }, async (t) => {
  const { chromium, CHROME } = require("../skills/explaincast/scripts/lib/browser");
  const { readText, unreadable } = require("../skills/explaincast/scripts/lib/ocr");
  const file = path.join(tmpRoot(t), "names.jpg");
  const names = ["张伟", "김민준", "Łukasz Żółć", "Jürgen Müller", "Тарас Кос", "Ľuboš Hľadík"];
  const browser = await chromium.launch({ executablePath: CHROME, headless: true });
  const page = await browser.newPage({ viewport: { width: 900, height: 600 }, deviceScaleFactor: 2 });
  await page.setContent(`<meta charset="utf-8"><body style="font: 20px/2 sans-serif; background: #fff">${names.map((name) => `<div>Owner: ${name}</div>`).join("")}`);
  await page.screenshot({ path: file, type: "jpeg", quality: 90 });
  await browser.close();
  for (const name of names) assert.strictEqual(screenHits(readText([file], { terms: [name] }).get(file), [], [name]).length, 1, name);
  assert.deepStrictEqual(screenHits(readText([file], { terms: ["李娜"] }).get(file), [], ["李娜", "Taras", "Ivana"]), []);
  assert.deepStrictEqual(unreadable([...names, "Νίκος", "דוד", "Guðrún", "Project Falcon"]), ["Νίκος", "דוד", "Guðrún"]);
});

test("a language file cut short doesn't count as there, and setup puts a whole one in its place", (t) => {
  const root = tmpRoot(t);
  const code = `
    const fs = require("fs"), path = require("path");
    const npm = require("./lib/npm");
    const { CACHE } = require("./lib/platform");
    const home = path.join(CACHE, "ocr");
    npm.installed = () => true;
    npm.install = (dir, packages) => Object.keys(packages).filter((name) => name.startsWith("@")).forEach((name) => {
      const folder = path.join(dir, "node_modules", name, "4.0.0_best_int");
      fs.mkdirSync(folder, { recursive: true });
      fs.writeFileSync(path.join(folder, name.split("/")[1] + ".traineddata.gz"), "whole");
    });
    const tesseract = require("./lib/tesseract");
    const { copyFileSync } = fs;
    fs.copyFileSync = (from, to) => { fs.writeFileSync(to, "wh"); throw new Error("ENOSPC"); };
    let error;
    try { tesseract.setup("en"); } catch (e) { error = e.message; }
    const after = [error, tesseract.ready("en"), fs.readdirSync(path.join(home, "languages"))];
    fs.writeFileSync(path.join(home, "languages", "eng.traineddata.gz.1.part"), "wh");
    after.push(tesseract.ready("en"));
    fs.copyFileSync = copyFileSync;
    tesseract.setup("en");
    after.push(tesseract.ready("en"), fs.readFileSync(path.join(home, "languages", "eng.traineddata.gz"), "utf8"));
    console.log(JSON.stringify(after));`;
  assert.deepStrictEqual(JSON.parse(inHome(root, code)), ["ENOSPC", false, [], false, true, "whole"]);
});

const recorder = (o) => termsOf({ username: "anna", home: "/home/anna", full: "", computers: [], email: "", mac: false, ...o }).map((t) => t.text);

test("an account or a full name that a system came with is nobody's", () => {
  assert.deepStrictEqual(recorder({}), ["anna", "/home/anna"]);
  assert.deepStrictEqual(recorder({ username: "ec2-user", home: "/home/ec2-user", full: "EC2 Default User" }), []);
  assert.deepStrictEqual(recorder({ username: "fedora", home: "/home/fedora", full: "Fedora Cloud User" }), []);
  assert.deepStrictEqual(recorder({ username: "ubuntu", home: "/home/ubuntu", full: "Ubuntu" }), []);
  for (const username of ["node", "vscode", "codespace", "vagrant", "centos"]) assert.deepStrictEqual(recorder({ username, home: `/home/${username}` }), []);
  assert.deepStrictEqual(recorder({ username: "admin", home: "C:\\Users\\admin", full: "Anna Karlsson" }), ["anna karlsson", "anna", "karlsson"], "a person's name on a shared account still counts");
  assert.deepStrictEqual(recorder({ username: "node", home: "/Users/node", mac: true }), ["node", "/users/node"], "a Mac's owner chose it");
});

test("a computer's name counts with and without its network, unless it is one nobody chose", () => {
  assert.deepStrictEqual(hostNames("anna-laptop.corp.example"), ["anna-laptop.corp.example", "anna-laptop"]);
  const [, short] = termsOf({ username: "root", home: "/root", full: "root", computers: hostNames("anna-laptop.corp.example"), email: "", mac: false });
  assert.deepStrictEqual(screenHits("deploy@anna-laptop:~$", [short]).map((h) => h.key), ["id:anna-laptop"]);
  for (const name of ["ubuntu", "Fedora", "debian", "raspberrypi", "raspberrypi.local", "localhost", "localhost.localdomain"]) assert.deepStrictEqual(hostNames(name), [], name);
  assert.deepStrictEqual(hostNames("ubuntu.corp.example"), ["ubuntu.corp.example"]);
  assert.deepStrictEqual(hostNames("192.168.1.5"), ["192.168.1.5"]);
});

test("setup.js installs the other parts when one fails, and says which did", async () => {
  const { install } = require("../skills/explaincast/scripts/setup");
  const tried = [];
  const part = (name, error) => ({ ready: () => false, install: async () => { tried.push(name); if (error) throw new Error(error); } });
  const parts = { ffmpeg: part("ffmpeg"), chromium: part("chromium", "lacks libnss3"), reader: part("reader", "npm failed"), voice: part("voice") };
  await assert.rejects(install([], parts), { message: "chromium: lacks libnss3\nreader: npm failed" });
  assert.deepStrictEqual(tried, ["ffmpeg", "chromium", "reader", "voice"]);
});

test("setup.js says which parts are here, and knows no others", { skip: MAC }, (t) => {
  const run = (...args) => spawnSync(process.execPath, [path.join(SCRIPTS, "setup.js"), ...args], { env: homeEnv(tmpRoot(t)), encoding: "utf8" });
  assert.deepStrictEqual(Object.keys(JSON.parse(run("--check").stdout)), ["ffmpeg", "chromium", "reader", "voice"]);
  const wrong = run("printer");
  assert.strictEqual(wrong.status, 1);
  assert.match(wrong.stderr, /no part called printer/);
});

test("take.js stops before recording when something is missing", (t) => {
  const root = tmpRoot(t);
  const r = spawnSync(process.execPath, [path.join(SCRIPTS, "take.js"), path.join(root, "none"), "--nonsense"], { env: homeEnv(root), encoding: "utf8" });
  assert.strictEqual(r.status, 1);
  assert.match(r.stderr, /^preflight: /);
});
