// The path of a small native Mac helper (the `<name>.swift` beside this file),
// compiled into the user's cache the first time. Its name there carries its
// source, as another copy of explaincast on this Mac may have another version.
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");
const { CACHE } = require("./platform");

function helper(name) {
  const src = path.join(__dirname, `${name}.swift`);
  const version = crypto.createHash("sha1").update(fs.readFileSync(src)).digest("hex").slice(0, 10);
  const bin = path.join(CACHE, `explaincast-${name}-${version}`);
  if (fs.existsSync(bin)) return bin;
  fs.mkdirSync(CACHE, { recursive: true });
  const r = spawnSync("swiftc", ["-O", src, "-o", bin], { encoding: "utf8" });
  if (r.status !== 0) throw new Error(`could not build ${name} (swiftc): ${(r.stderr || "").slice(-400)}`);
  return bin;
}

module.exports = { helper };
