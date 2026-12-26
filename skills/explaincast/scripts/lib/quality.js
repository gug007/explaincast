// video.json "quality": how sharp the picture is, and so how long the video
// takes to make. It sets the picture only; the sound is the same at every
// level. A timeline keeps its zooms and pointer path in the normal picture's
// pixels (layout.js OUT), so one take renders at any level.
const { OUT, ZOOM } = require("./layout");

// `scale`: the landscape picture's size against OUT. `density`: how many
// pixels a web page is recorded at for each of its points; a window is
// recorded at its screen's own. `quick` records a web page without waiting out
// the time in which nothing on it moves (webstage.js `still`). `preset` and
// `crf`: x264's, with `masterCrf` for a render the edit encodes once more.
// `cardsAtOnce`: how many cards are drawn side by side, each in real time.
const QUALITIES = {
  low: { scale: 0.5, density: ZOOM, quick: true, preset: "veryfast", crf: 20, masterCrf: 14, cardsAtOnce: 4 },
  normal: { scale: 1, density: ZOOM, quick: false, preset: "medium", crf: 18, masterCrf: 12, cardsAtOnce: 1 },
  high: { scale: 1.5, density: 3, quick: false, preset: "slow", crf: 16, masterCrf: 10, cardsAtOnce: 1 },
};
const DEFAULT_QUALITY = "normal";
const NAMES = Object.keys(QUALITIES).join(", ");

const isQuality = (name) => typeof name === "string" && Object.hasOwn(QUALITIES, name);

// What is wrong with a "quality", or null.
const qualityProblem = (name) => (name == null || isQuality(name) ? null : `"quality" is ${NAMES} (got ${JSON.stringify(name)})`);

function qualityOf(video) {
  const problem = qualityProblem(video.quality);
  if (problem) throw new Error(`video.json ${problem}`);
  const name = video.quality ?? DEFAULT_QUALITY;
  const q = QUALITIES[name];
  return { name, ...q, zoom: ZOOM * q.scale, out: { width: OUT.width * q.scale, height: OUT.height * q.scale } };
}

// How this video's take is recorded, and so what an earlier take must have to
// stand in for it. A window is recorded at its screen's own density and in real
// time whatever the quality, so any take of one will do.
function recordingOf(video) {
  if (video.target?.type !== "web") return { density: 0, quick: false };
  const { density, quick } = qualityOf(video);
  return { density, quick };
}

// Pure: what a take (`timeline`) lacks for `need` (recordingOf), or null when
// it will do. A take from before densities were kept was recorded at ZOOM.
function lacks(timeline, { density = 0, quick = true } = {}) {
  if (timeline.quick && !quick) return "was recorded quickly, without the waits";
  const has = timeline.density ?? ZOOM;
  return has < density ? `was recorded at ${has}x, not ${density}x` : null;
}

// x264's settings; `master` for a render that is encoded once more.
const encodeArgs = (q, { master = false } = {}) => ["-c:v", "libx264", "-preset", q.preset, "-crf", String(master ? q.masterCrf : q.crf)];

// A take's zooms in the picture this quality draws.
const zoomsAt = (zooms, { scale }) => (scale === 1 ? zooms : zooms.map((z) => ({ ...z, cx: z.cx * scale, cy: z.cy * scale })));

module.exports = { QUALITIES, DEFAULT_QUALITY, isQuality, qualityProblem, qualityOf, recordingOf, lacks, encodeArgs, zoomsAt };
