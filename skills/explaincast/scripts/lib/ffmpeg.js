const { spawn } = require("child_process");
const { onTeardown } = require("./teardown");

// Runs ffmpeg to its end. `onTime(ms)` is told about once a second how much of
// the output is written. A run that stops takes its ffmpeg with it.
function ffmpeg(args, { onTime } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn("ffmpeg", ["-y", "-v", "error", ...(onTime ? ["-progress", "pipe:1", "-stats_period", "1"] : []), ...args], { stdio: ["ignore", onTime ? "pipe" : "ignore", "pipe"] });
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

module.exports = { ffmpeg };
