// Packages explaincast installs for itself, at exact versions, each set in a
// folder of its own in the user's cache.
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");
const { WINDOWS } = require("./platform");

// npm is a .cmd on Windows, which only a shell starts, and one that looks in
// the current folder first. `args` never hold anything a shell would read.
function npm(args, opts = {}) {
  const how = { encoding: "utf8", windowsHide: true, cwd: os.homedir(), ...opts };
  return WINDOWS ? spawnSync(["npm", ...args].join(" "), { ...how, shell: true }) : spawnSync("npm", args, how);
}

// `packages` is { name: version }. A second try picks up what a first one cut
// short left behind.
function install(dir, packages) {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify({ private: true, dependencies: packages }));
  // ONNX Runtime would fetch its CUDA build on Linux, which nothing here uses.
  const env = { ...process.env, ONNXRUNTIME_NODE_INSTALL_CUDA: "skip" };
  const attempt = () => npm(["install", "--no-audit", "--no-fund", "--loglevel=error"], { cwd: dir, env });
  let r = attempt();
  if (r.status !== 0 && !r.error) r = attempt();
  if (r.status === 0) return;
  const names = Object.entries(packages).map(([name, version]) => `${name} ${version}`).join(" and ");
  const reason = r.error?.message || r.signal || `exit ${r.status}`;
  throw new Error(`could not install ${names} into ${dir} (npm, ${reason}): ${(r.stderr?.trim() || r.stdout?.trim() || "").slice(-400)}`);
}

function versionIn(dir, name) {
  try {
    return JSON.parse(fs.readFileSync(path.join(dir, "node_modules", name, "package.json"), "utf8")).version;
  } catch {
    return null;
  }
}

const installed = (dir, packages) => Object.entries(packages).every(([name, version]) => versionIn(dir, name) === version);

module.exports = { npm, install, installed };
