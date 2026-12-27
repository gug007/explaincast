// Where an API key is kept: the Keychain on a Mac, Credential Manager on
// Windows, a file only the user can read on Linux, as a server there has no
// keyring to unlock. Each is found by its account, such as "openai". On a Mac
// the user saves it with `security`, so only the others have a `set`.
const { execFileSync, spawnSync } = require("child_process");
const fs = require("fs");
const path = require("path");
const { CONFIG, MAC, WINDOWS } = require("./platform");
const { powershell } = require("./powershell");

const SERVICE = "explaincast";

const keychain = {
  has: (account) => spawnSync("security", ["find-generic-password", "-s", SERVICE, "-a", account], { stdio: "ignore" }).status === 0,
  get: (account) => execFileSync("security", ["find-generic-password", "-s", SERVICE, "-a", account, "-w"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim(),
};

// The Win32 calls for a generic credential (type 1) kept for this user on this
// computer (persist 2). A key passes as base64 through a pipe, never in a
// command's arguments.
const CREDENTIAL_API = `
$ErrorActionPreference = 'Stop'
Add-Type -Namespace Explaincast -Name Cred -MemberDefinition @'
[StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
public struct Item { public int Flags; public int Type; public string Target; public string Comment; public long Written; public int Size; public IntPtr Blob; public int Persist; public int AttributeCount; public IntPtr Attributes; public string Alias; public string User; }
[DllImport("advapi32.dll", EntryPoint = "CredReadW", CharSet = CharSet.Unicode, SetLastError = true)] public static extern bool Read(string target, int type, int flags, out IntPtr item);
[DllImport("advapi32.dll", EntryPoint = "CredWriteW", CharSet = CharSet.Unicode, SetLastError = true)] public static extern bool Write(ref Item item, int flags);
[DllImport("advapi32.dll")] public static extern void CredFree(IntPtr item);
'@
$marshal = [Runtime.InteropServices.Marshal]
$item = New-Object Explaincast.Cred+Item
`;
const readCredential = (target) => `${CREDENTIAL_API}
$found = [IntPtr]::Zero
if (-not [Explaincast.Cred]::Read('${target}', 1, 0, [ref]$found)) { exit 1 }
$item = $marshal::PtrToStructure($found, [Type]$item.GetType())
$bytes = New-Object byte[] $item.Size
$marshal::Copy($item.Blob, $bytes, 0, $item.Size)
[Explaincast.Cred]::CredFree($found)
[Console]::Out.Write([Convert]::ToBase64String($bytes))`;
const writeCredential = (target, account) => `${CREDENTIAL_API}
$bytes = [Convert]::FromBase64String([Console]::In.ReadLine())
$item.Type = 1; $item.Persist = 2; $item.Target = '${target}'; $item.User = '${account}'; $item.Size = $bytes.Length
$item.Blob = $marshal::AllocHGlobal($bytes.Length)
$marshal::Copy($bytes, 0, $item.Blob, $bytes.Length)
if (-not [Explaincast.Cred]::Write([ref]$item, 0)) { throw "error $($marshal::GetLastWin32Error())" }`;

const credentialManager = {
  has: (account) => !!credentialManager.get(account),
  get(account) {
    const r = powershell(readCredential(`${SERVICE}/${account}`));
    return r.status === 0 ? Buffer.from(r.stdout.trim(), "base64").toString("utf8").trim() : "";
  },
  set(account, key) {
    const r = powershell(writeCredential(`${SERVICE}/${account}`, account), { input: `${Buffer.from(key, "utf8").toString("base64")}\n` });
    if (r.status !== 0) throw new Error(`Credential Manager didn't save the key: ${(r.stderr || r.error?.message || "").trim().slice(-300)}`);
  },
};

const fileOf = (account) => path.join(CONFIG, "keys", account);
const keyFiles = {
  has: (account) => !!keyFiles.get(account),
  get: (account) => (fs.existsSync(fileOf(account)) ? fs.readFileSync(fileOf(account), "utf8").trim() : ""),
  set(account, key) {
    const file = fileOf(account);
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    // The mode counts only for a file that is new.
    fs.rmSync(file, { force: true });
    fs.writeFileSync(file, `${key}\n`, { mode: 0o600 });
  },
};

module.exports = { SERVICE, store: MAC ? keychain : WINDOWS ? credentialManager : keyFiles };
