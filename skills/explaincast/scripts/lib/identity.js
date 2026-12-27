// Who is recording, as the terms a video must not show: the account name, home
// folder, full name, computer names and Git email. They are never written down,
// only matched against the take.
const os = require("os");
const { spawnSync } = require("child_process");
const { MAC, WINDOWS } = require("./platform");
const { powershell } = require("./powershell");
const { hideTerms } = require("./words");
const { isSyllabic } = require("./alphabets");

// Accounts a server, a container or a new system comes with: they name nobody,
// and a page may well say "root" or "node".
const SHARED_ACCOUNTS = [
  ..."root admin administrator user guest test demo dev developer runner runneradmin nobody nonroot".split(" "),
  ..."ubuntu debian fedora centos rocky almalinux alpine arch opensuse kali pi vagrant core freebsd".split(" "),
  ..."ec2-user cloud-user azureuser opc bitnami".split(" "),
  ..."node vscode codespace gitpod coder jovyan docker app pwuser jenkins circleci gitlab-runner containeruser containeradministrator".split(" "),
];
// What a computer nobody has named is called, or one named for what it does.
const DEFAULT_HOSTNAMES = [
  ..."localhost linux archlinux archiso nixos manjaro linuxmint mint pop-os endeavouros gentoo raspberrypi penguin docker-desktop".split(" "),
  ..."server host web www api db mail build ci staging prod production desktop laptop workstation computer windows".split(" "),
];
const NOBODY = { account: new Set(SHARED_ACCOUNTS), computer: new Set([...SHARED_ACCOUNTS, ...DEFAULT_HOSTNAMES]) };
const namesNobody = (name, kind = "account") => NOBODY[kind].has(name.toLowerCase());
// A system image fills the full name in too: "EC2 Default User", "Ubuntu".
const isImageName = (full) => /\buser$/i.test(full) || full.split(/\s+/).every((word) => namesNobody(word));

const out = (cmd, args) => (spawnSync(cmd, args, { encoding: "utf8", windowsHide: true }).stdout || "").trim();

const FULL_NAME = `[Console]::OutputEncoding = [Text.Encoding]::UTF8
([adsi]"WinNT://$env:USERDOMAIN/$env:USERNAME,user").FullName`;
// A domain that can't be reached would hold the lookup up for a minute.
const LOOKUP_MS = 15000;

function fullName(username) {
  if (MAC) return out("id", ["-F"]);
  if (WINDOWS) return (powershell(FULL_NAME, { timeout: LOOKUP_MS }).stdout || "").trim();
  const [, , , , comment = ""] = out("getent", ["passwd", username]).split(":");
  return comment.split(",")[0].trim();
}

// A Linux computer's name can carry its network's, while a prompt shows only
// the first part of it.
const LOCAL_NETWORK = /^(local|localdomain|lan|home|internal|home\.arpa)$/i;
function hostNames(hostname) {
  const [short, ...rest] = hostname.split(".");
  const network = rest.join(".");
  if (namesNobody(short, "computer")) return network && !LOCAL_NETWORK.test(network) ? [hostname] : [];
  return /[a-z]/i.test(short) ? [hostname, short] : [hostname];
}

function computerNames() {
  if (MAC) return ["ComputerName", "LocalHostName"].map((name) => out("scutil", ["--get", name]));
  return hostNames(os.hostname());
}

// Pure: the terms for one recorder. On a Mac every name counts, as its owner
// chose them all.
function termsOf({ username, home, full, computers, email, mac = MAC }) {
  const terms = [];
  const add = (text, why, min = 3) => {
    const t = (text || "").trim().toLowerCase();
    if (t.length >= (isSyllabic(t) ? 2 : min) && !terms.some((x) => x.text === t)) terms.push({ text: t, why });
  };
  if (mac || !namesNobody(username)) {
    add(username, "account name");
    add(home, "home folder path");
  }
  if (mac || !isImageName(full)) {
    add(full, "full name");
    for (const part of full.split(/\s+/)) if (mac || !namesNobody(part)) add(part, "full name", 4);
  }
  for (const name of computers) add(name, "computer name");
  add(email, "email");
  return terms.map((t) => ({ ...t, re: new RegExp(`(?<![a-z0-9])${t.text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![a-z0-9])`) }));
}

function identity() {
  const { username } = os.userInfo();
  return termsOf({ username, home: os.homedir(), full: fullName(username), computers: computerNames(), email: out("git", ["config", "--global", "user.email"]) });
}

// Every name the screen is searched for, as text: the recorder's `terms` and
// video.json "hide".
const namesToFind = (terms, hide) => [...terms.map((t) => t.text), ...hideTerms(hide)];

module.exports = { identity, namesToFind, termsOf, hostNames };
