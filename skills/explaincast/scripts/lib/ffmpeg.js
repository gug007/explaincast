const fs = require("fs");
const path = require("path");
const { spawn, spawnSync } = require("child_process");
const { onTeardown } = require("./teardown");

// How this ffmpeg reads a filter graph from a file: by an option of its own in
// the versions that still have one (6 does), else as -/filter_complex (9 does).
let graphOption;
function readsGraph() {
  const options = () => spawnSync("ffmpeg", ["-hide_banner", "-h", "long"], { encoding: "utf8", maxBuffer: 1 << 26, windowsHide: true }).stdout || "";
  return (graphOption ??= options().includes("-filter_complex_script") ? "-filter_complex_script" : "-/filter_complex");
}

// A command as short as it goes, since Windows takes 32,767 characters of one
// and a long video's filter graph alone has more. The graph goes in on stdin,
// and inputs are named from the first one's folder, where most of them are.
function shorten(args) {
  const inputs = args.flatMap((arg, i) => (args[i - 1] === "-i" && path.isAbsolute(arg) ? [i] : []));
  const folder = inputs.length ? path.dirname(args[inputs[0]]) : null;
  const cwd = folder && fs.existsSync(folder) ? folder : undefined;
  const short = [...args];
  for (const i of cwd ? inputs : []) {
    const from = path.relative(cwd, args[i]);
    if (from.length < args[i].length && !from.startsWith("-")) short[i] = from;
  }
  const at = args.indexOf("-filter_complex");
  if (at < 0) return { args: short, cwd };
  short.splice(at, 2, readsGraph(), "pipe:0");
  return { args: short, cwd, input: args[at + 1] };
}

// Runs ffmpeg to its end. `onTime(ms)` is told about once a second how much of
// the output is written. A run that stops takes its ffmpeg with it.
function ffmpeg(args, { onTime } = {}) {
  return new Promise((resolve, reject) => {
    const { args: short, cwd, input } = shorten(args);
    const child = spawn("ffmpeg", ["-y", "-nostdin", "-v", "error", ...(onTime ? ["-progress", "pipe:1", "-stats_period", "1"] : []), ...short], { cwd, stdio: [input == null ? "ignore" : "pipe", onTime ? "pipe" : "ignore", "pipe"] });
    // An ffmpeg that stops before it has read the graph says why on stderr.
    child.stdin?.on("error", () => {}).end(input);
    const settled = onTeardown(() => child.kill("SIGKILL"));
    let errors = "";
    child.stderr.setEncoding("utf8").on("data", (d) => (errors = (errors + d).slice(-2000)));
    child.stdout?.setEncoding("utf8").on("data", (d) => {
      const at = [...d.matchAll(/^out_time_us=(\d+)/gm)].at(-1);
      if (at) onTime(Number(at[1]) / 1000);
    });
    const end = (why) => {
      settled();
      if (why) reject(new Error(`ffmpeg failed (${why}):\n${errors}`));
      else resolve();
    };
    child.on("error", (e) => end(e.code || e.message));
    child.on("close", (code, signal) => end(code === 0 ? null : signal || `exit ${code}`));
  });
}

module.exports = { ffmpeg, shorten };
