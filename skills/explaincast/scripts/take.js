#!/usr/bin/env node
// take.js <video folder> [flags]: checks this computer, then records and
// renders, keeping it awake through long waits. take.sh is the same.
const path = require("path");
const { spawnSync } = require("child_process");
const { keepAwake } = require("./lib/awake");

const PREFLIGHT = path.join(__dirname, "lib", "preflight.js");
const args = process.argv.slice(2);

// With no arguments make.js prints its usage.
if (args.length) {
  const preflight = spawnSync(process.execPath, [PREFLIGHT, ...args], { stdio: "inherit" });
  if (preflight.status !== 0) process.exit(1);
  keepAwake();
}
require("./lib/make");
