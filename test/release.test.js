// scripts/release.sh with git and gh played by a script that writes down what
// it was asked: nothing here commits, tags or pushes. release.sh is run by the
// maintainer, on a Mac or Linux.
const nodeTest = require("node:test");
const test = process.platform === "win32" ? nodeTest.skip : nodeTest;
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");

const FAKE_GIT = `#!/bin/sh
echo "git $*" >> "$CALLS"
case "$1" in
  tag) if [ "$2" = "-l" ]; then printf '%s' "$TAGS"; fi ;;
  branch) echo "\${BRANCH:-main}" ;;
  status) if [ "$3" = "--" ]; then cmp -s "$4" plugin.before || echo " M $4"; else printf '%s' "$DIRTY"; fi ;;
  merge-base) [ -z "$BEHIND" ] ;;
  rev-list) echo "\${COMMITS:-3}" ;;
  push) [ -z "$REFUSED" ] ;;
esac
`;

function release(t, args, { version = "0.2.0", passes = true, ...says } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "explaincast-release-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const put = (file, text, mode) => {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), text, { mode });
  };
  const plugin = `{\n  "name": "explaincast",\n  "version": "${version}"\n}\n`;
  put("scripts/release.sh", fs.readFileSync(path.join(__dirname, "../scripts/release.sh"), "utf8"), 0o755);
  put(".claude-plugin/plugin.json", plugin);
  put("plugin.before", plugin);
  put("test/one.test.js", `require("node:test")("one", () => { if (!${passes}) throw new Error("broken"); });`);
  put(".github/render-sample.js", "");
  put("bin/git", FAKE_GIT, 0o755);
  put("bin/gh", '#!/bin/sh\necho "gh $*" >> "$CALLS"\n', 0o755);
  const calls = path.join(dir, "calls");
  fs.writeFileSync(calls, "");
  const { NODE_TEST_CONTEXT, ...env } = process.env;
  const run = spawnSync("sh", [path.join(dir, "scripts/release.sh"), ...args], {
    encoding: "utf8",
    env: { ...env, ...says, CALLS: calls, PATH: `${path.join(dir, "bin")}:${env.PATH}` },
  });
  const changed = fs.readFileSync(calls, "utf8").split("\n").filter((c) => /^(git (commit|tag -[ad]|push)|gh )/.test(c));
  return { ...run, changed, version: JSON.parse(fs.readFileSync(path.join(dir, ".claude-plugin/plugin.json"), "utf8")).version };
}

test("the next version comes from the newest tag", (t) => {
  const next = (bump, TAGS) => release(t, ["next", bump], { TAGS }).stdout.trim();
  assert.equal(next("patch", "v0.9.12\n"), "v0.9.13");
  assert.equal(next("minor", "v0.9.12\n"), "v0.10.0");
  assert.equal(next("major", "v0.9.12\n"), "v1.0.0");
  assert.equal(next("minor", ""), "v0.2.0");
});

test("a release sets the version, then tags and pushes it with main", (t) => {
  const run = release(t, ["patch"], { TAGS: "v0.2.0\n" });
  assert.equal(run.status, 0, run.stderr);
  assert.equal(run.version, "0.2.1");
  assert.deepEqual(run.changed, [
    "git commit --quiet -m chore(release): v0.2.1 -- .claude-plugin/plugin.json",
    "git tag -a v0.2.1 -m v0.2.1",
    "git push --quiet --atomic origin main v0.2.1",
    "gh release create v0.2.1 --verify-tag --generate-notes",
  ]);
});

test("a version already set needs no commit of its own", (t) => {
  const run = release(t, ["minor"], { TAGS: "" });
  assert.equal(run.status, 0, run.stderr);
  assert.equal(run.version, "0.2.0");
  assert.equal(run.changed[0], "git tag -a v0.2.0 -m v0.2.0");
});

for (const [why, says, message] of [
  ["another branch", { BRANCH: "try/it" }, /main branch/],
  ["changes that aren't committed", { DIRTY: " M README.md" }, /commit your changes/],
  ["newer commits on GitHub", { BEHIND: "1" }, /pull them first/],
  ["nothing new", { COMMITS: "0" }, /nothing has changed since v0\.2\.0/],
  ["a failing test", { passes: false }, /nothing was released/],
]) {
  test(`${why} stops it before anything changes`, (t) => {
    const run = release(t, ["patch"], { TAGS: "v0.2.0\n", ...says });
    assert.equal(run.status, 1);
    assert.match(run.stderr, message);
    assert.deepEqual(run.changed, []);
    assert.equal(run.version, "0.2.0");
  });
}

test("a version set ahead isn't taken back", (t) => {
  const run = release(t, ["patch"], { TAGS: "" });
  assert.equal(run.status, 1);
  assert.match(run.stderr, /already says v0\.2\.0, so v0\.1\.1 would go backwards/);
  assert.deepEqual(run.changed, []);
});

test("a push GitHub refuses takes the tag back, so it can be tried again", (t) => {
  const run = release(t, ["patch"], { TAGS: "v0.2.0\n", REFUSED: "1" });
  assert.equal(run.status, 1);
  assert.equal(run.changed.at(-1), "git tag -d v0.2.1");
});
