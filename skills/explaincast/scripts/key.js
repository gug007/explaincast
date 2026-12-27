#!/usr/bin/env node
// key.js openai|gemini|google-cloud: saves an API key for the cloud voices on
// Linux and Windows. It asks for the key, so the key is in no command.
const { KEYS } = require("./lib/keys");
const { store } = require("./lib/keystore");

const [account] = process.argv.slice(2);

function fail(message) {
  console.error(message);
  process.exit(1);
}

// The line typed or pasted, which is not shown.
function ask() {
  const { stdin } = process;
  process.stdout.write("Key: ");
  stdin.setRawMode?.(true);
  stdin.setEncoding("utf8");
  return new Promise((resolve) => {
    let text = "";
    const done = () => {
      stdin.setRawMode?.(false);
      stdin.pause();
      process.stdout.write("\n");
      resolve(text);
    };
    stdin.on("end", done);
    stdin.on("data", (chunk) => {
      for (const c of chunk) {
        if (c === "\u0003") process.exit(130);
        if (c === "\r" || c === "\n") return done();
        text = c === "\u007f" || c === "\b" ? text.slice(0, -1) : text + c;
      }
    });
  });
}

(async () => {
  if (!Object.hasOwn(KEYS, account ?? "")) fail(`usage: key.js ${Object.keys(KEYS).join("|")}`);
  if (!store.set) fail("on a Mac the key goes in the Keychain: https://github.com/gug007/explaincast#set-up-your-openai-key");
  // A terminal puts these marks around a paste.
  const key = (await ask()).replace(/\u001b\[20[01]~/g, "").trim();
  if (!/^[\w.-]{20,}$/.test(key)) fail("that doesn't look like an API key, so nothing was saved");
  store.set(account, key);
  if (store.get(account) !== key) fail("the key wasn't saved");
  console.log(`saved your ${KEYS[account].name} key`);
})().catch((e) => fail(e.message));
