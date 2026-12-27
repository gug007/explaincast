const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");
const { homeEnv, configIn } = require("./home");
const { checkVideo } = require("../skills/explaincast/scripts/lib/lint");

const MAC = process.platform === "darwin";
const NEW = path.join(__dirname, "../skills/explaincast/scripts/new.js");

// A fresh temp folder, removed after the test.
function tmpRoot(t) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "explaincast-new-")));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}

// Runs new.js in `root` (tmpRoot's by default), which is also its home, so the
// user's own settings.json stays out of it; returns the video's folder.
function scaffold(t, args, root = tmpRoot(t)) {
  const out = execFileSync(process.execPath, [NEW, ...args], { cwd: root, env: { ...homeEnv(root), EXPLAINCAST_DIR: root }, encoding: "utf8" });
  return { root, dir: out.trim().split("\n").pop(), out };
}

const load = (dir) => {
  const file = path.join(dir, "beats.js");
  delete require.cache[file];
  return { video: JSON.parse(fs.readFileSync(path.join(dir, "video.json"), "utf8")), beats: require(file) };
};

const IDEA = ["--file", "page.html", "--for", "me"];

test("an idea video starts from a treatment and an empty stage, with the kit beside it, and is refused until both are written", (t) => {
  const { dir, out } = scaffold(t, ["How <caching> works", ...IDEA]);
  const page = fs.readFileSync(path.join(dir, "page.html"), "utf8");
  assert.match(page, /<title>How &lt;caching&gt; works<\/title>/);
  assert.match(page, /idea\/stage\.js/);
  for (const f of ["stage.css", "stage.js", "windows.css", "LICENSE-lucide.txt"]) assert.ok(fs.existsSync(path.join(dir, "idea", f)), f);
  assert.doesNotMatch(page, /class="(screen|ui-)/, "the stage starts with nothing drawn on it");
  assert.match(out, /an empty stage/);
  const { video, beats } = load(dir);
  assert.deepStrictEqual(video.target, { type: "web", file: "page.html", cursor: false });
  assert.match(beats.first.toString(), /go\(s, "first"\)/);
  const { errors } = checkVideo(video, beats, { dir });
  assert.ok(errors.includes("the page page.html still has a TODO placeholder"), errors.join("\n"));
  assert.ok(errors.some((e) => /"treatment" still has a TODO placeholder/.test(e)), errors.join("\n"));
});

test("the page draws every scene its treatment names", (t) => {
  const { dir } = scaffold(t, ["How caching works", ...IDEA]);
  const { video, beats } = load(dir);
  video.treatment = { subject: "A page, a stopwatch and a shelf of saved copies.", look: "The shop's own green and its rounded type.", scenes: [{ id: "race", shows: "Two stopwatches, one per visit." }, { id: "shelf", shows: "The saved copy on a shelf." }] };
  const page = (body) => fs.writeFileSync(path.join(dir, "page.html"), `<script src="idea/stage.js"></script>${body}`);
  page('<section class="scene wide" id="race"></section><div class="scenery" id="shelf"></div><section class="scene" id="extra"></section>');
  const first = checkVideo(video, beats, { dir });
  assert.ok(first.errors.includes('treatment scene "shelf" is not in the page; draw it as <section class="scene" id="shelf">'), first.errors.join("\n"));
  assert.ok(first.warnings.includes('the page has a scene "extra" that the treatment does not list'), first.warnings.join("\n"));
  page('<section class="scene" id="race"></section><section id="shelf" class="scene"></section>');
  const second = checkVideo(video, beats, { dir });
  assert.ok(!second.errors.some((e) => /treatment/.test(e)) && !second.warnings.some((w) => /scene/.test(w)), [...second.errors, ...second.warnings].join("\n"));
});

test("a page that is already there is left alone", (t) => {
  const { root, dir } = scaffold(t, ["How caching works", ...IDEA]);
  fs.writeFileSync(path.join(dir, "page.html"), "<p>mine</p>");
  fs.rmSync(path.join(dir, "idea"), { recursive: true });
  scaffold(t, ["How caching works", ...IDEA, "--force"], root);
  assert.strictEqual(fs.readFileSync(path.join(dir, "page.html"), "utf8"), "<p>mine</p>");
  assert.ok(!fs.existsSync(path.join(dir, "idea")));
});

test("a page that loads a missing local file is an error; a TODO outside the kit is the page's own business", (t) => {
  const { dir } = scaffold(t, ["How caching works", ...IDEA]);
  fs.writeFileSync(path.join(dir, "page.html"), '<link rel="stylesheet" href="idea/stage.css"><script src="lib/missing.js"></script><script src="https://cdn.example.com/x.js"></script><a href="#top">TODO board</a>');
  const { video, beats } = load(dir);
  const { errors } = checkVideo(video, beats, { dir });
  assert.ok(errors.includes("the page page.html loads lib/missing.js, which is not there"), errors.join("\n"));
  assert.ok(!errors.some((e) => /stage\.css|cdn\.example|#top|page\.html still has/.test(e)), errors.join("\n"));
});

test("a project's look reaches video.json with its files named from the project", (t) => {
  const root = tmpRoot(t);
  fs.writeFileSync(path.join(root, ".explaincast.json"), JSON.stringify({ for: "client", look: { canvas: "#0e2a3c", ink: "#ffffff", font: "brand/Sans-Bold.woff2", logo: "brand/logo.svg" } }));
  const { dir } = scaffold(t, ["Checkout", "--url", "http://localhost:3000"], root);
  const { video } = load(dir);
  assert.strictEqual(video.for, "client");
  assert.deepStrictEqual(video.look, { canvas: "#0e2a3c", ink: "#ffffff", font: path.join(root, "brand/Sans-Bold.woff2"), logo: path.join(root, "brand/logo.svg") });
  fs.writeFileSync(path.join(root, ".explaincast.json"), JSON.stringify({ look: { font: "Avenir Next" } }));
  const named = scaffold(t, ["Checkout", "--url", "http://localhost:3000", "--force"], root);
  assert.deepStrictEqual(load(named.dir).video.look, { font: "Avenir Next" }, "an installed font's name is no path");
});

test("a web or app video gets no page", (t) => {
  const { dir } = scaffold(t, ["Checkout", "--url", "http://localhost:3000", "--for", "me"]);
  assert.ok(!fs.existsSync(path.join(dir, "idea")));
  assert.doesNotMatch(fs.readFileSync(path.join(dir, "beats.js"), "utf8"), /window\.go/);
});

test("a project's web clock and mock reach a video that names its own URL, with the mock's files named from the project", (t) => {
  const root = tmpRoot(t);
  const mock = { "**/api/user": "fixtures/user.json", "**/api/plan": { name: "Team" } };
  fs.writeFileSync(path.join(root, ".explaincast.json"), JSON.stringify({ for: "me", target: { type: "web", url: "http://localhost:3000", clock: "2026-03-14T10:00", mock } }));
  const want = { clock: "2026-03-14T10:00", mock: { "**/api/user": path.join(root, "fixtures/user.json"), "**/api/plan": { name: "Team" } } };
  assert.deepStrictEqual(load(scaffold(t, ["Checkout"], root).dir).video.target, { type: "web", url: "http://localhost:3000", ...want });
  assert.deepStrictEqual(load(scaffold(t, ["Settings", "--url", "http://localhost:3000/settings"], root).dir).video.target, { type: "web", url: "http://localhost:3000/settings", ...want });
  if (MAC) assert.deepStrictEqual(load(scaffold(t, ["Notes", "--app", "Notes"], root).dir).video.target, { type: "window", app: "Notes" });
});

test("a desktop app is refused off a Mac, with what to record instead", { skip: MAC }, (t) => {
  assert.throws(() => scaffold(t, ["Notes", "--app", "Notes"]), /recorded on a Mac only[\s\S]*--url/);
});

test("the user's settings.json adds its pronounce and heard entries under the project's", (t) => {
  const root = tmpRoot(t);
  const settings = configIn(root);
  fs.mkdirSync(settings, { recursive: true });
  fs.writeFileSync(path.join(settings, "settings.json"), JSON.stringify({ voice: "openai", pronounce: { lpm: "l p m", nginx: "engine x" }, heard: { clod: "claude" } }));
  fs.writeFileSync(path.join(root, ".explaincast.json"), JSON.stringify({ pronounce: { nginx: "N jinx" } }));
  const { dir, out } = scaffold(t, ["Words", ...IDEA], root);
  const { video } = load(dir);
  assert.deepStrictEqual(video.pronounce, { lpm: "l p m", nginx: "N jinx" });
  assert.deepStrictEqual(video.heard, { clod: "claude" });
  assert.ok(!("voice" in video), "the narrator is read from settings.json on every run instead");
  assert.match(out, /pronounce and heard from .*settings\.json/);
});

test("a Russian or Ukrainian title names its folder in Latin letters, and a taken name points to --slug", (t) => {
  const root = tmpRoot(t);
  const web = ["--url", "http://localhost:3000", "--for", "me"];
  assert.strictEqual(path.basename(scaffold(t, ["Колесо по клику: что делаем", ...web], root).dir), "koleso-po-kliku-chto-delaem");
  assert.strictEqual(path.basename(scaffold(t, ["Як працює кошик", ...web], root).dir), "yak-pratsyuye-koshyk");
  assert.strictEqual(path.basename(scaffold(t, ["How the cart works", ...web], root).dir), "how-the-cart-works");
  assert.throws(() => scaffold(t, ["Как работает корзина", ...web, "--slug", "koleso-po-kliku-chto-delaem"], root), /for a new video pass --slug <another name>/);
});

test("--quality reaches video.json over the project's own, and a wrong one is refused", (t) => {
  const root = tmpRoot(t);
  const web = ["--url", "http://localhost:3000", "--for", "me"];
  assert.ok(!("quality" in load(scaffold(t, ["Plain", ...web], root).dir).video), "normal goes unsaid");
  fs.writeFileSync(path.join(root, ".explaincast.json"), JSON.stringify({ quality: "high" }));
  assert.strictEqual(load(scaffold(t, ["From the project", ...web], root).dir).video.quality, "high");
  assert.strictEqual(load(scaffold(t, ["Asked for", ...web, "--quality", "low"], root).dir).video.quality, "low");
  assert.throws(() => scaffold(t, ["Wrong", ...web, "--quality", "best"], root), /--quality is low, normal, high/);
});

test("--device starts a phone video, over a size the project sets", (t) => {
  const root = tmpRoot(t);
  fs.writeFileSync(path.join(root, ".explaincast.json"), JSON.stringify({ target: { type: "web", url: "http://x", width: 900, height: 600 } }));
  const { dir } = scaffold(t, ["Buy a plant", "--device", "iphone"], root);
  assert.deepStrictEqual(load(dir).video.target, { type: "web", url: "http://x", device: "iphone" });
  if (MAC) assert.throws(() => scaffold(t, ["Notes", "--app", "Notes", "--device", "iphone"], root), /only a web target/);
  assert.throws(() => scaffold(t, ["Old", "--url", "http://x", "--device", "nokia"], root), /"device" is iphone/);
});
