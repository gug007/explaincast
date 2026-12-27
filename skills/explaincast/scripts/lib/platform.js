// What differs between a Mac, a Linux and a Windows computer: where explaincast
// keeps things, what the computer is called, and how a program is found.
const fs = require("fs");
const os = require("os");
const path = require("path");

const MAC = process.platform === "darwin";
const WINDOWS = process.platform === "win32";
const MACHINE = MAC ? "Mac" : "computer";

const underHome = (...parts) => path.join(os.homedir(), ...parts);
// The folder an environment variable names, else its usual place.
const named = (env, usual) => (path.isAbsolute(process.env[env] || "") ? process.env[env] : usual);

function folders() {
  if (MAC) return { cache: underHome("Library", "Caches"), config: underHome("Library", "Application Support"), videos: underHome("Movies") };
  if (WINDOWS) return { cache: named("LOCALAPPDATA", underHome("AppData", "Local")), config: named("APPDATA", underHome("AppData", "Roaming")), videos: underHome("Videos") };
  return { cache: named("XDG_CACHE_HOME", underHome(".cache")), config: named("XDG_CONFIG_HOME", underHome(".config")), videos: underHome("Videos") };
}

const { cache, config, videos } = folders();
const CACHE = path.join(cache, "explaincast");
const CONFIG = path.join(config, "explaincast");
const VIDEOS = process.env.EXPLAINCAST_DIR || path.join(videos, "explaincast");

function onPath(bin) {
  const endings = WINDOWS ? (process.env.PATHEXT || ".COM;.EXE;.BAT;.CMD").toLowerCase().split(";") : [""];
  const dirs = (process.env.PATH || "").split(path.delimiter).filter(Boolean);
  return dirs.some((dir) => endings.some((ending) => fs.existsSync(path.join(dir, bin + ending))));
}

module.exports = { MAC, WINDOWS, MACHINE, CACHE, CONFIG, VIDEOS, onPath };
