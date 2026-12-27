// Moving a file over or away from one that may be in use. Windows refuses to
// while another program has it open, which for a reader, a virus scanner or an
// indexer is over in moments, and for a video player only once it is closed.
const fs = require("fs");
const { WINDOWS } = require("./platform");

const HELD = new Set(["EPERM", "EACCES", "EBUSY"]);
const PATIENCE_MS = 3000;
const AGAIN_MS = 50;

const wait = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

function move(from, to, { patienceMs = PATIENCE_MS } = {}) {
  const until = Date.now() + patienceMs;
  for (;;) {
    try {
      return fs.renameSync(from, to);
    } catch (e) {
      if (!HELD.has(e.code)) throw e;
      if (Date.now() < until) {
        wait(AGAIN_MS);
        continue;
      }
      if (WINDOWS) e.message += "\nanother program has it open, such as a video player: close it there and run this again";
      throw e;
    }
  }
}

// `moves` are [from, to], in order: every one of them is made, or none is.
function moveAll(moves) {
  const made = [];
  try {
    for (const [from, to] of moves) {
      move(from, to);
      made.push([from, to]);
    }
  } catch (e) {
    for (const [from, to] of made.reverse()) move(to, from);
    throw e;
  }
}

module.exports = { move, moveAll };
