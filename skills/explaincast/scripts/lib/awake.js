// Keeps the computer from going to sleep for as long as this process runs. A
// small process of its own asks the system for it, and ends with this one.
const { spawn } = require("child_process");
const { MAC, WINDOWS } = require("./platform");
const { PROGRAM, argsFor } = require("./powershell");

// ES_CONTINUOUS | ES_SYSTEM_REQUIRED
const STAY_AWAKE = "0x80000001";
const windowsScript = (pid) => `
$kernel = Add-Type -PassThru -Namespace Explaincast -Name Awake -MemberDefinition '[DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint flags);'
[void]$kernel::SetThreadExecutionState([uint32]'${STAY_AWAKE}')
Wait-Process -Id ${pid} -ErrorAction SilentlyContinue`;

function holder(pid) {
  if (MAC) return ["caffeinate", ["-dims", "-w", String(pid)]];
  if (WINDOWS) return [PROGRAM, argsFor(windowsScript(pid))];
  return ["systemd-inhibit", ["--what=idle:sleep", "--who=explaincast", "--why=Making a video", "tail", `--pid=${pid}`, "-f", "/dev/null"]];
}

// Where nothing can hold it awake (a container, a server) the video is made all
// the same.
function keepAwake() {
  const [program, args] = holder(process.pid);
  const child = spawn(program, args, { stdio: "ignore", windowsHide: true, detached: !WINDOWS });
  child.on("error", () => {});
  child.unref();
}

module.exports = { keepAwake };
