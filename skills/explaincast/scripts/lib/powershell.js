// Runs a script in the PowerShell every Windows has. It goes encoded, so
// nothing in it needs quoting.
const { spawnSync } = require("child_process");

const PROGRAM = "powershell.exe";
const argsFor = (script) => ["-NoProfile", "-NonInteractive", "-EncodedCommand", Buffer.from(`$ProgressPreference = 'SilentlyContinue'\n${script}`, "utf16le").toString("base64")];
const powershell = (script, opts = {}) => spawnSync(PROGRAM, argsFor(script), { encoding: "utf8", windowsHide: true, ...opts });

module.exports = { PROGRAM, argsFor, powershell };
