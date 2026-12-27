#!/usr/bin/env node
// new.js "<title>" (--url <url> | --file <page.html> | --app <name>) [--device iphone] [--for public|client|me]
//        [--slug <slug>] [--card "<short title>"] [--brand "<closing card>"] [--quality low|normal|high]
//        [--vertical] [--force]
// Starts <slug>/ in the videos folder (platform.js VIDEOS) with video.json and
// beats.js, and for an idea a "treatment" to write in video.json and an empty
// stage to draw its scenes on, with the kit beside it in idea/.
// The nearest .explaincast.json up from the current folder supplies the
// project's defaults (DEFAULT_KEYS). The user's settings.json adds its own
// "pronounce" and "heard" entries under the project's.
const fs = require("fs");
const path = require("path");
const { parseArgs } = require("util");
const { AUDIENCES } = require("./lib/audience");
const { isFontFile } = require("./lib/look");
const { mockFrom, isMap } = require("./lib/fixtures");
const { userSettings, SETTINGS } = require("./lib/settings");
const { qualityProblem } = require("./lib/quality");
const { deviceProblem } = require("./lib/phone");
const { begin } = require("./lib/progress");
const { MAC, VIDEOS } = require("./lib/platform");

const USAGE = 'usage: new.js "<title>" (--url <url> | --file <page.html> | --app <name>) [--device iphone] [--for public|client|me] [--slug <slug>] [--card "<short title>"] [--brand "<closing card>"] [--quality low|normal|high] [--vertical] [--force]';
const DEFAULT_KEYS = ["target", "for", "brand", "look", "hide", "pronounce", "heard", "voice", "style", "language", "quality", "vertical"];
const MAX_SLUG = 60;
const KIT = path.join(__dirname, "..", "idea");
const KIT_FILES = ["stage.css", "stage.js", "windows.css", "LICENSE-lucide.txt"];
// What an idea video is made of, written before its page: lint.js holds the page to it.
const TREATMENT = {
  subject: "TODO: the real things this subject is made of, in the viewer's words.",
  look: "TODO: where the colours and type come from: the product, the project's look, or the subject's own world.",
  scenes: [{ id: "TODO", shows: "TODO: what is drawn, as the thing it really is." }],
};

function fail(message) {
  console.error(message);
  process.exit(2);
}

// The look's font and logo are named from the project's folder, and the video
// folder is elsewhere, so they are written into video.json as absolute paths.
function lookFrom(look, dir) {
  if (!look || typeof look !== "object" || Array.isArray(look)) return look;
  const files = { ...look };
  const local = (v) => typeof v === "string" && v.trim() && !path.isAbsolute(v);
  if (local(files.font) && isFontFile(files.font)) files.font = path.resolve(dir, files.font);
  if (local(files.logo)) files.logo = path.resolve(dir, files.logo);
  return files;
}

function projectDefaults(from = process.cwd()) {
  for (let dir = from; ; dir = path.dirname(dir)) {
    const file = path.join(dir, ".explaincast.json");
    if (fs.existsSync(file)) {
      const all = JSON.parse(fs.readFileSync(file, "utf8"));
      console.log(`defaults from ${file}`);
      const picked = Object.fromEntries(DEFAULT_KEYS.filter((k) => k in all).map((k) => [k, all[k]]));
      if (picked.look) picked.look = lookFrom(picked.look, dir);
      if (picked.target?.mock) picked.target = { ...picked.target, mock: mockFrom(picked.target.mock, dir) };
      return picked;
    }
    if (dir === path.dirname(dir)) return {};
  }
}

// The user's own words for every video, settings.json "pronounce" and "heard"
// (a product or a person's name the voice or the transcript gets wrong), under
// the project's entries for the same words.
function withUserWords(defaults) {
  let settings;
  try {
    settings = userSettings();
  } catch (e) {
    fail(e.message);
  }
  const out = { ...defaults };
  const from = [];
  for (const k of ["pronounce", "heard"]) {
    const mine = settings[k];
    if (!isMap(mine) || !Object.keys(mine).length) continue;
    out[k] = { ...mine, ...defaults[k] };
    from.push(k);
  }
  if (from.length) console.log(`${from.join(" and ")} from ${SETTINGS}`);
  return out;
}

// Russian and Ukrainian letters as Latin ones, so a Cyrillic title names its
// folder too instead of every one being "video". Ukrainian, told by і, ї, є
// or ґ, follows its national system (г is h, и is y).
const RU_LATIN = { а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ё: "yo", ж: "zh", з: "z", и: "i", й: "y", к: "k", л: "l", м: "m", н: "n", о: "o", п: "p", р: "r", с: "s", т: "t", у: "u", ф: "f", х: "kh", ц: "ts", ч: "ch", ш: "sh", щ: "shch", ъ: "", ы: "y", ь: "", э: "e", ю: "yu", я: "ya" };
const UK_LATIN = { ...RU_LATIN, г: "h", ґ: "g", є: "ye", и: "y", і: "i", ї: "yi" };

function slugOf(title) {
  const low = title.toLowerCase();
  const latin = /[іїєґ]/.test(low) ? UK_LATIN : RU_LATIN;
  const slug = [...low].map((c) => latin[c] ?? c).join("").replace(/[^a-z0-9\s-]/g, "").trim().replace(/\s+/g, "-") || "video";
  return slug.length <= MAX_SLUG ? slug : slug.slice(0, Math.max(slug.lastIndexOf("-", MAX_SLUG), 1));
}

const { values: o, positionals } = parseArgs({
  args: process.argv.slice(2),
  options: { for: { type: "string" }, url: { type: "string" }, file: { type: "string" }, app: { type: "string" }, device: { type: "string" }, slug: { type: "string" }, card: { type: "string" }, brand: { type: "string" }, quality: { type: "string" }, vertical: { type: "boolean" }, force: { type: "boolean" } },
  allowPositionals: true,
});
const title = positionals[0];
if (!title) fail(USAGE);
const defaults = withUserWords(projectDefaults());
// A project's web "clock", "mock" and "device" stay with a video that names its own URL.
const fixed = ({ type, clock, mock, device } = {}) => (type === "web" ? { ...(clock != null && { clock }), ...(mock != null && { mock }), ...(device != null && { device }) } : {});
const named = o.url ? { type: "web", url: o.url, ...fixed(defaults.target) } : o.file ? { type: "web", file: o.file, cursor: false } : o.app ? { type: "window", app: o.app } : defaults.target;
if (!named) fail(`what does the video show?\n${USAGE}`);
if (named.type === "window" && !MAC) fail("a desktop app is recorded on a Mac only; on this computer record a website or web app (--url), or draw it as a page (--file page.html)");
const { width, height, ...anySize } = named;
const target = o.device ? { ...anySize, device: o.device } : named;
const device = deviceProblem(target);
if (device) fail(device);
const audience = o.for || defaults.for || "public";
if (!AUDIENCES[audience]) fail(`--for is ${Object.keys(AUDIENCES).join(", ")}`);
if (o.quality) {
  const problem = qualityProblem(o.quality);
  if (problem) fail(`--${problem.replace(/"/g, "")}`);
}

const dir = path.join(VIDEOS, o.slug || slugOf(title));
if (fs.existsSync(dir) && !o.force) fail(`${dir} exists; for a new video pass --slug <another name>, or --force to rewrite this one's video.json and beats.js`);

const { cards } = AUDIENCES[audience];
const brand = o.brand || defaults.brand;
const idea = !!target.file;
const narration = [
  ...(cards ? [{ id: "title", text: `${title}. TODO: one sentence on what this video shows.` }] : []),
  { id: "first", text: idea ? "TODO: the first step of the idea." : "TODO: the first step, naming the control before the click lands on it." },
  ...(cards ? [{ id: "wrap", text: "TODO: what the viewer can do now." }] : []),
  ...(cards && brand ? [{ id: "outro", ms: 3200 }] : []),
];
const video = {
  ...defaults,
  title,
  for: audience,
  target,
  ...(brand && { brand }),
  ...(o.quality && { quality: o.quality }),
  ...(o.vertical && { vertical: true }),
  ...(idea && { treatment: TREATMENT }),
  narration,
  ...(audience === "public" && { youtube: { hook: ["TODO: what the video shows.", "TODO: who it is for."], learn: ["TODO"], tags: ["TODO"] } }),
};
const beat = (id, body) => `  async ${id}(s) {\n    ${body}\n  },\n`;
const beats = [
  `// ${title}. Every call a beat can make: the skill's reference/beats.md${idea ? "; the page's: reference/idea-pages.md" : ""}.\n`,
  ...(idea ? ["// go() runs a step of the page; the take checks the page itself at the end of every line.\nconst go = (s, step) => s.page.evaluate((k) => window.go(k), step);\n"] : []),
  "module.exports = {\n",
  ...(cards ? [beat("title", `await s.card(${JSON.stringify(o.card || title)});`)] : []),
  beat("first", idea ? 'await s.at("TODO word");\n    await go(s, "first");' : 'await s.click("TODO selector", { cue: "TODO word" });'),
  ...(cards ? [beat("wrap", "await s.hold(0);")] : []),
  ...(cards && brand ? [beat("outro", `await s.card(${JSON.stringify(brand)}, { hold: true });`)] : []),
  "};\n",
].join("");

fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(path.join(dir, "video.json"), `${JSON.stringify(video, null, 2)}\n`);
fs.writeFileSync(path.join(dir, "beats.js"), beats);
begin(dir);
// A page that is already there is the user's: only a new one gets the empty stage and the kit.
const page = idea && path.resolve(dir, target.file);
if (page && !fs.existsSync(page)) {
  const kit = path.join(path.dirname(page), "idea");
  fs.mkdirSync(kit, { recursive: true });
  for (const f of KIT_FILES) fs.copyFileSync(path.join(KIT, f), path.join(kit, f));
  const html = fs.readFileSync(path.join(KIT, "page.html"), "utf8").replaceAll("{{title}}", title.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]));
  fs.writeFileSync(page, html);
  console.log(`page ${page}: an empty stage; write video.json "treatment" first, then draw its scenes (reference/idea-pages.md)`);
}
console.log(dir);
