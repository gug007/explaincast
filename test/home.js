// The environment of a program whose home is `root`, on any system: the user's
// own settings, cache and keys stay out of it.
const path = require("path");

const homeEnv = (root) => ({
  ...process.env,
  HOME: root,
  USERPROFILE: root,
  APPDATA: path.join(root, "AppData", "Roaming"),
  LOCALAPPDATA: path.join(root, "AppData", "Local"),
  XDG_CONFIG_HOME: path.join(root, ".config"),
  XDG_CACHE_HOME: path.join(root, ".cache"),
});

const CONFIG = { darwin: ["Library", "Application Support"], win32: ["AppData", "Roaming"] }[process.platform] || [".config"];
const configIn = (root) => path.join(root, ...CONFIG, "explaincast");

module.exports = { homeEnv, configIn };
