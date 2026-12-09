// The user's own settings, outside the skill's folder so updating the skill
// keeps them: the narrator for every video (voice.js), which an app that makes
// videos with explaincast, like lpm, writes here, and the "pronounce" and
// "heard" entries every new video starts with (new.js).
const fs = require("fs");
const os = require("os");
const path = require("path");

const SETTINGS = path.join(os.homedir(), "Library", "Application Support", "explaincast", "settings.json");

function userSettings(file = SETTINGS) {
  let text;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch (e) {
    if (e.code === "ENOENT") return {};
    throw e;
  }
  try {
    return JSON.parse(text) ?? {};
  } catch (e) {
    throw new Error(`${file} isn't JSON: ${e.message}`);
  }
}

module.exports = { SETTINGS, userSettings };
