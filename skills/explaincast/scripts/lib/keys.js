// The user's API keys for the cloud voices: an environment variable, else the
// one in the system's key store (keystore.js), where lpm's Video settings or
// the user's own command put it.
const path = require("path");
const { MAC } = require("./platform");
const { SERVICE, store } = require("./keystore");

const KEYS = {
  openai: { env: "OPENAI_API_KEY", name: "OpenAI", get: "https://platform.openai.com/api-keys (the account needs billing set up)", guide: "https://github.com/gug007/explaincast#set-up-your-openai-key" },
  gemini: { env: "GEMINI_API_KEY", name: "Gemini", get: "https://aistudio.google.com/apikey" },
  "google-cloud": { env: "GOOGLE_CLOUD_API_KEY", name: "Google Cloud", get: "https://console.cloud.google.com/apis/credentials (on a project with the Cloud Text-to-Speech API and billing turned on)" },
};

const saveCommand = (account) =>
  MAC
    ? `printf 'Key: '; read -rs k; echo; security add-generic-password -s ${SERVICE} -a ${account} -U -w "$k"; unset k`
    : `node "${path.join(__dirname, "..", "key.js")}" ${account}`;

function keySteps(account) {
  const k = KEYS[account];
  return [
    `1. Create a key at ${k.get}`,
    `2. In ${MAC ? "Terminal" : "a terminal"}, run this and paste the key when it says Key: (nothing shows as you paste):`,
    `     ${saveCommand(account)}`,
    `   Or set ${k.env} instead, or add it in lpm's Video settings window. Never paste the key into your coding agent's chat.`,
    ...(k.guide ? [`   Step by step: ${k.guide}`] : []),
  ].map((l) => `      ${l}`).join("\n");
}

// Asked once per line of narration, and each look starts a program.
const known = new Map();
function hasKey(account) {
  if (process.env[KEYS[account].env]) return true;
  if (!known.has(account)) known.set(account, store.has(account));
  return known.get(account);
}

function apiKey(account) {
  const k = KEYS[account];
  if (process.env[k.env]) return process.env[k.env];
  try {
    const key = store.get(account);
    if (key) return key;
  } catch {
    // no key under this name
  }
  throw new Error(`no ${k.name} API key found:\n${keySteps(account)}`);
}

module.exports = { KEYS, keySteps, hasKey, apiKey };
