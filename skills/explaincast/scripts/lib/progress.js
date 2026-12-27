// progress.json in a video's folder: the step a run is at, how far the whole
// run is and how long is left, for lpm or an agent to read. Only the first
// estimate is printed, since a line per percent would fill an agent's context.
const fs = require("fs");
const path = require("path");
const { CACHE, WINDOWS } = require("./platform");
const { move } = require("./files");

const LABELS = {
  voice: "recording the voice",
  check: "trying the steps",
  record: "recording the screen",
  cards: "drawing the cards",
  render: "rendering the video",
  vertical: "rendering the vertical cut",
  review: "checking the video",
};
// How long a step takes for each of its units (a line for the voice, a
// millisecond of video for the rest) until this computer has done one.
const USUAL = { voice: 2500, check: 0.12, record: 0.5, cards: 0.1, render: 0.6, vertical: 0.9, review: 0.2 };
const SPEEDS = path.join(CACHE, "speeds.json");
const TICK_MS = 1000;
// A reader counts down by itself, so the file is written again when it would be
// this far off, or this old.
const OFF_S = 3;
const OLD_MS = 10000;

const readJson = (file) => {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return {};
  }
};
function writeJson(file, value, patience) {
  const part = `${file}.${process.pid}.part`;
  try {
    fs.writeFileSync(part, JSON.stringify(value, null, 2));
    move(part, file, patience);
  } finally {
    fs.rmSync(part, { force: true });
  }
}
// The lpm project and tab a run was started from, for lpm to show it there.
const startedFrom = (env = process.env) => ({ ...(env.LPM_PROJECT_NAME && { project: env.LPM_PROJECT_NAME }), ...(env.LPM_PANE_ID && { tab: env.LPM_PANE_ID }) });

// A video whose script is being written, before its first run.
function begin(dir, from = startedFrom(), at = new Date().toISOString()) {
  writeJson(path.join(dir, "progress.json"), { run: "script", state: "working", label: "writing the script", startedAt: at, updatedAt: at, ...from });
}
const roughly = (s) => (s < 90 ? `${Math.max(5, Math.round(s / 5) * 5)} s` : `${Math.round(s / 60)} min`);

class Progress {
  steps = [];
  step = null;
  percent = 0;
  state = "working";

  // `run` is what is being made: "voice", "dry run" or "video". Without a
  // `dir` nothing is written.
  constructor({ dir, run, log = console.log, speeds = SPEEDS, now = Date.now, from = startedFrom() }) {
    Object.assign(this, { file: dir && path.join(dir, "progress.json"), run, log, speeds, now, from });
    this.learned = readJson(speeds);
    this.startedAt = now();
    if (!this.file) return;
    this.timer = setInterval(() => this.write(), TICK_MS);
    this.timer.unref();
    process.once("exit", () => this.end("stopped"));
  }

  // The run's steps in order: { id, ms } for one whose length is known, or
  // { id, units, key } for one timed by what it took before under `key`. Called
  // again when more is known; the step under way keeps its place.
  plan(steps) {
    this.steps = steps.map((s) => ({ ...s, ms: s.ms ?? s.units * (this.learned[s.key] ?? USUAL[s.id]) }));
    if (this.step && !this.steps.some((s) => s.id === this.step.id)) this.steps.unshift(this.step);
    if (this.step) this.step = Object.assign(this.steps.find((s) => s.id === this.step.id), { at: this.step.at, marks: this.step.marks });
  }

  start(id, ms) {
    this.learn();
    let next = this.steps.find((s) => s.id === id);
    if (!next) this.steps.splice(this.steps.indexOf(this.step) + 1, 0, (next = { id, ms: ms ?? 0 }));
    if (ms != null) next.ms = ms;
    this.step = Object.assign(next, { at: this.now(), marks: [] });
    this.write(true);
    if (!this.file || this.said || id === "voice") return;
    this.said = true;
    this.log(`about ${roughly(this.left() / 1000)} left; ${this.file} has the step, the percentage and the time left as it goes`);
  }

  // How far the step is, from 0 to 1. Its speed is measured from the first of
  // these, so what a step does before it can tell doesn't count.
  at(done) {
    if (!this.step) return;
    const mark = { done: Math.min(1, done), at: this.now() };
    this.step.marks = [this.step.marks[0] ?? mark, mark];
  }

  learn() {
    const { units, key, at } = this.step || {};
    if (!units || !key) return;
    const took = (this.now() - at) / units;
    this.learned[key] = this.learned[key] ? (this.learned[key] + took) / 2 : took;
  }

  // Milliseconds until the run is over.
  left() {
    const rest = this.steps.slice(this.steps.indexOf(this.step) + 1).reduce((sum, s) => sum + s.ms, 0);
    if (!this.step) return rest;
    const { ms, at, marks: [first, last] } = this.step;
    const now = this.now();
    const moved = first ? last.done - first.done : 0;
    const own = moved > 0.03 ? ((last.at - first.at) * (1 - last.done)) / moved - (now - last.at) : ms - (now - at);
    return Math.max(own, moved > 0.03 ? 0 : ms * 0.05) + rest;
  }

  write(force = false) {
    if (!this.file || (this.state !== "working" && !force)) return;
    const now = this.now();
    const passed = now - this.startedAt;
    const left = this.state === "working" ? this.left() : 0;
    if (this.state === "done") this.percent = 100;
    else if (this.state === "working") this.percent = Math.max(this.percent, Math.min(99, Math.round((100 * passed) / (passed + left || 1))));
    const secondsLeft = Math.round(left / 1000);
    const { was } = this;
    const expected = was && was.secondsLeft - (now - was.at) / 1000;
    if (!force && was && Math.abs(secondsLeft - expected) < OFF_S && now - was.at < OLD_MS) return;
    this.was = { secondsLeft, at: now };
    const { id } = this.step || {};
    // Nothing is written after the last one, so only that waits for a reader.
    const patience = this.state === "working" ? { patienceMs: 0 } : {};
    try {
      writeJson(this.file, {
        run: this.run,
        state: this.state,
        ...(id && { step: id, label: LABELS[id], number: this.steps.indexOf(this.step) + 1, of: this.steps.length }),
        percent: this.percent,
        secondsLeft,
        startedAt: new Date(this.startedAt).toISOString(),
        updatedAt: new Date(now).toISOString(),
        pid: process.pid,
        ...this.from,
        ...(this.error && { error: this.error }),
      }, patience);
    } catch {
      // Windows refuses to replace a file someone is reading, which is over by
      // the next time; anywhere else the folder is gone.
      if (WINDOWS) this.was = null;
      else this.file = null;
    }
  }

  // "done", "failed" or, when the process went away in the middle, "stopped".
  end(state, error) {
    if (this.state !== "working") return;
    if (state === "done") this.learn();
    this.state = state;
    if (error) this.error = String(error.message || error).split("\n")[0];
    clearInterval(this.timer);
    this.write(true);
    if (state !== "done" || !this.file) return;
    try {
      fs.mkdirSync(path.dirname(this.speeds), { recursive: true });
      writeJson(this.speeds, { ...readJson(this.speeds), ...this.learned });
    } catch {}
  }
}

module.exports = { Progress, begin, startedFrom, LABELS };
