// The user's API keys for the cloud voices: an environment variable, else the
// Keychain item lpm's Video settings or the user's own `security` command saved
// under the service "explaincast".
const { execFileSync, spawnSync } = require("child_process");

const SERVICE = "explaincast";
const KEYS = {
  openai: { env: "OPENAI_API_KEY", name: "OpenAI", get: "https://platform.openai.com/api-keys (the account needs billing set up)", guide: "https://github.com/gug007/explaincast#set-up-your-openai-key" },
  gemini: { env: "GEMINI_API_KEY", name: "Gemini", get: "https://aistudio.google.com/apikey" },
  "google-cloud": { env: "GOOGLE_CLOUD_API_KEY", name: "Google Cloud", get: "https://console.cloud.google.com/apis/credentials (on a project with the Cloud Text-to-Speech API and billing turned on)" },
};

function keySteps(account) {
  const k = KEYS[account];
  return [
    `1. Create a key at ${k.get}`,
    "2. In Terminal, run this and paste the key when it says Key: (nothing shows as you paste):",
    `     printf 'Key: '; read -rs k; echo; security add-generic-password -s ${SERVICE} -a ${account} -U -w "$k"; unset k`,
    `   Or set ${k.env} instead, or add it in lpm's Video settings window. Never paste the key into your coding agent's chat.`,
    ...(k.guide ? [`   Step by step: ${k.guide}`] : []),
  ].map((l) => `      ${l}`).join("\n");
}

// A Keychain lookup runs `security`, and a run asks once per line.
const inKeychain = new Map();
function hasKey(account) {
  if (process.env[KEYS[account].env]) return true;
  if (!inKeychain.has(account)) {
    inKeychain.set(account, spawnSync("security", ["find-generic-password", "-s", SERVICE, "-a", account], { stdio: "ignore" }).status === 0);
  }
  return inKeychain.get(account);
}

function apiKey(account) {
  const k = KEYS[account];
  if (process.env[k.env]) return process.env[k.env];
  try {
    return execFileSync("security", ["find-generic-password", "-s", SERVICE, "-a", account, "-w"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    // no key under this name
  }
  throw new Error(`no ${k.name} API key found:\n${keySteps(account)}`);
}

module.exports = { KEYS, keySteps, hasKey, apiKey };
