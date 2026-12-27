// ffmpeg for a Linux or Windows computer without one that can make an MP4: the
// static builds of the ffmpeg-static project, checked against these hashes and
// kept in the user's cache. On a Mac it comes from Homebrew.
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const zlib = require("zlib");
const { spawnSync } = require("child_process");
const { CACHE, MAC, WINDOWS, onPath } = require("./platform");

const BIN = path.join(CACHE, "bin");
const RELEASE = "https://github.com/eugeneware/ffmpeg-static/releases/download/b6.1.1";
const DOWNLOAD_SIZE = "about 60 MB";
const DOWNLOAD_TIMEOUT_MS = 10 * 60000;
const HASHES = {
  "linux-x64": { ffmpeg: "bfe8a8fc511530457b528c48d77b5737527b504a3797a9bc4866aeca69c2dffa", ffprobe: "25d9b6ccb05e3d9de9e04e31e2506d8dd7f9f0418981965ac6df12e8d3afd067" },
  "linux-arm64": { ffmpeg: "754a678672298bc68156adff58aa7385a592c2b30b1d0ae8750c45c915c4bac0", ffprobe: "2ab6aba60ee84412dff9188720703376cb4e7aaf7e0b5e43aa8249f2acae5bf8" },
  "win32-x64": { ffmpeg: "8883a3dffbd0a16cf4ef95206ea05283f78908dbfb118f73c83f4951dcc06d77", ffprobe: "f309e6223ad89d2fe54bccd420a7709b66fd27540674e92309578ed491a43c8d" },
};
// Windows on ARM runs the x64 build.
const BUILD = WINDOWS ? "win32-x64" : `${process.platform}-${process.arch}`;
const TOOLS = Object.entries(HASHES[BUILD] || {});
const fileOf = (tool) => path.join(BIN, WINDOWS ? `${tool}.exe` : tool);

const encodesMp4 = () => (spawnSync("ffmpeg", ["-hide_banner", "-encoders"], { encoding: "utf8", windowsHide: true }).stdout || "").includes("libx264");
const ffmpegWorks = () => onPath("ffmpeg") && onPath("ffprobe") && encodesMp4();
const downloaded = () => TOOLS.length > 0 && TOOLS.every(([tool]) => fs.existsSync(fileOf(tool)));

// Puts the downloaded ffmpeg first on PATH, for this process and all it starts,
// when the user's own is missing or can't make an MP4.
function useOwnFfmpeg() {
  if (MAC || !downloaded() || ffmpegWorks()) return;
  process.env.PATH = [BIN, process.env.PATH].filter(Boolean).join(path.delimiter);
}

async function download([tool, hash]) {
  const url = `${RELEASE}/${tool}-${BUILD}.gz`;
  const res = await fetch(url, { signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  const packed = Buffer.from(await res.arrayBuffer());
  const got = crypto.createHash("sha256").update(packed).digest("hex");
  if (got !== hash) throw new Error(`${url} is not the file it should be (sha256 ${got})`);
  const part = `${fileOf(tool)}.${process.pid}.part`;
  fs.writeFileSync(part, zlib.gunzipSync(packed), { mode: 0o755 });
  fs.renameSync(part, fileOf(tool));
}

// Returns what it did, or null when a working ffmpeg was there.
async function setupFfmpeg(log = () => {}) {
  useOwnFfmpeg();
  if (ffmpegWorks()) return null;
  if (!TOOLS.length) throw new Error(`install ffmpeg with libx264: there is none to download for ${BUILD}`);
  log(`downloading ffmpeg, once (${DOWNLOAD_SIZE})`);
  fs.mkdirSync(BIN, { recursive: true });
  await Promise.all(TOOLS.map(download));
  useOwnFfmpeg();
  if (!ffmpegWorks()) throw new Error(`the ffmpeg downloaded to ${BIN} doesn't run here; install ffmpeg yourself`);
  return "downloaded ffmpeg";
}

module.exports = { BIN, useOwnFfmpeg, ffmpegWorks, setupFfmpeg };
