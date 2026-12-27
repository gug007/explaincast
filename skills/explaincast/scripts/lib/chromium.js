// Installs Playwright and the Chromium it drives (browser.js uses them). On a
// Mac Playwright is a global install of the user's; anywhere else, where that
// often needs an administrator, it is explaincast's own in the user's cache.
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");
const { CACHE, MAC } = require("./platform");
const npm = require("./npm");

const PLAYWRIGHT_HOME = path.join(CACHE, "browser");
const PLAYWRIGHT = { "playwright-core": "1.66.1" };
const LIBRARIES_NAMED = 4;

// browser.js looks once, as it loads, so what it found before an install is
// dropped.
function browser() {
  const file = require.resolve("./browser");
  delete require.cache[file];
  return require(file);
}

function setupPlaywright(log) {
  if (MAC || process.env.PLAYWRIGHT_CORE || npm.installed(PLAYWRIGHT_HOME, PLAYWRIGHT)) return null;
  log("installing Playwright, once");
  npm.install(PLAYWRIGHT_HOME, PLAYWRIGHT);
  return "installed Playwright";
}

const playwrightCli = (core) => path.join(core, "cli.js");
const hasChromium = ({ CHROME }) => !!CHROME && fs.existsSync(CHROME);

// What Chromium lacks of a Linux system, which a server or a minimal install
// comes without: shared libraries, and a font to draw text in. Null when it has
// everything.
function systemLacks(chrome) {
  if (process.platform !== "linux") return null;
  const out = (cmd, args) => spawnSync(cmd, args, { encoding: "utf8" }).stdout;
  const libraries = [...new Set((out("ldd", [chrome]) || "").match(/\S+(?= => not found)/g))];
  const more = libraries.length > LIBRARIES_NAMED ? ` and ${libraries.length - LIBRARIES_NAMED} more` : "";
  const lacks = [];
  if (libraries.length) lacks.push(`the system libraries Chromium needs (${libraries.slice(0, LIBRARIES_NAMED).join(", ")}${more})`);
  if (out("fc-list", [])?.trim() === "") lacks.push("a font to draw text in");
  return lacks.join(" and ") || null;
}

// Returns what it `did`, the Playwright `core` it did it with, and what the
// system still `lacks`, with the step that adds it: that takes an administrator.
function setupChromium(log = () => {}) {
  const did = [setupPlaywright(log)];
  let found = browser();
  if (!hasChromium(found)) {
    log("downloading Playwright's Chromium");
    const r = spawnSync(process.execPath, [playwrightCli(found.CORE), "install", "chromium"], { stdio: "inherit", windowsHide: true });
    if (r.status !== 0) throw new Error(`Playwright's Chromium: node "${playwrightCli(found.CORE)}" install chromium`);
    did.push("installed Playwright's Chromium");
    found = browser();
  }
  const lacks = systemLacks(found.CHROME);
  const step = `sudo "${process.execPath}" "${playwrightCli(found.CORE)}" install-deps chromium (Debian and Ubuntu; on another system install its own chromium package, which brings them)`;
  return { did: did.filter(Boolean), core: found.CORE, lacks: lacks && `${lacks}: ${step}` };
}

function chromiumReady() {
  try {
    const found = browser();
    return hasChromium(found) && !systemLacks(found.CHROME);
  } catch {
    return false;
  }
}

// As root, by a sudo that asks for nothing, or by the desktop's own password
// window. Returns whether one of them could.
function installSystemParts(core) {
  const install = [process.execPath, playwrightCli(core), "install-deps", "chromium"];
  const hasDesktop = process.env.DISPLAY || process.env.WAYLAND_DISPLAY;
  const ways = process.getuid() === 0 ? [install] : [["sudo", "-n", ...install], ...(hasDesktop ? [["pkexec", ...install]] : [])];
  return ways.some(([program, ...args]) => spawnSync(program, args, { stdio: ["ignore", "inherit", "inherit"] }).status === 0);
}

module.exports = { PLAYWRIGHT_HOME, setupChromium, chromiumReady, installSystemParts };
