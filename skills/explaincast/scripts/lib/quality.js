// video.json "quality": how good the picture is, and so how long the video
// takes to make. The video is the same size (layout.js OUT) and sounds the same
// at every level. A timeline keeps its zooms and pointer path in that size's
// pixels, so one take renders at any level.
const { OUT, ZOOM } = require("./layout");

// `density`: how many pixels a web page is recorded at for each of its points;
// a window is recorded at its screen's own. The picture is composed at that
// density and brought down to its size at the end, so a zoom has more of the
// page to show. `quick` records a web page without waiting out
// the time in which nothing on it moves (webstage.js `still`). `preset` and
// `crf`: x264's, with `masterCrf` for a render the edit encodes once more.
// `cardsAtOnce`: how many cards are drawn side by side, each in real time.
// `checks`: whether the finished video is checked (checksOf).
const QUALITIES = {
  low: { density: ZOOM, quick: true, preset: "veryfast", crf: 23, masterCrf: 14, cardsAtOnce: 3, checks: false },
  normal: { density: ZOOM, quick: false, preset: "medium", crf: 18, masterCrf: 12, cardsAtOnce: 1, checks: true },
  high: { density: 3, quick: false, preset: "slow", crf: 14, masterCrf: 8, cardsAtOnce: 1, checks: true },
};
const DEFAULT_QUALITY = "normal";
const NAMES = Object.keys(QUALITIES).join(", ");

const isQuality = (name) => typeof name === "string" && Object.hasOwn(QUALITIES, name);

// What is wrong with a "quality", or null.
const qualityProblem = (name) => (name == null || isQuality(name) ? null : `"quality" is ${NAMES} (got ${JSON.stringify(name)})`);

// This video's quality, for rendering `timeline`'s take when there is one:
// `scale` is how much larger than OUT the picture is composed (`drawn`, at
// `zoom` pixels per point), which is no more than the take has the pixels for.
function qualityOf(video, timeline) {
  const problem = qualityProblem(video.quality);
  if (problem) throw new Error(`video.json ${problem}`);
  const name = video.quality ?? DEFAULT_QUALITY;
  const q = QUALITIES[name];
  const has = timeline ? densityOf(timeline) : video.target?.type === "web" ? q.density : ZOOM;
  const scale = Math.max(1, Math.min(q.density, has) / ZOOM);
  return { name, ...q, scale, zoom: ZOOM * scale, drawn: { width: OUT.width * scale, height: OUT.height * scale } };
}

// How this video's take is recorded, and so what an earlier take must have to
// stand in for it. A window is recorded at its screen's own density and in real
// time whatever the quality, so any take of one will do.
function recordingOf(video) {
  if (video.target?.type !== "web") return { density: 0, quick: false };
  const { density, quick } = qualityOf(video);
  return { density, quick };
}

// A window's take, or one from before densities were kept, counts as ZOOM.
const densityOf = (timeline) => timeline.density ?? ZOOM;

// Pure: what a take (`timeline`) lacks for `need` (recordingOf), or null when
// it will do.
function lacks(timeline, { density = 0, quick = true } = {}) {
  if (timeline.quick && !quick) return "was recorded quickly, without the waits";
  const has = densityOf(timeline);
  return has < density ? `was recorded at ${has}x, not ${density}x` : null;
}

// The checks (qa.js) a finished video gets: "all", or at a quality without them
// "none". A video that lists "hide" terms has its screen read even then, since
// those are the words someone said must not show.
const checksOf = (quality, video) => (quality.checks ? "all" : video.hide?.length ? "screen" : "none");

// x264's settings; `master` for a render that is encoded once more.
const encodeArgs = (q, { master = false } = {}) => ["-c:v", "libx264", "-preset", q.preset, "-crf", String(master ? q.masterCrf : q.crf)];

// A take's zooms in the picture as this quality composes it.
const zoomsAt = (zooms, { scale }) => (scale === 1 ? zooms : zooms.map((z) => ({ ...z, cx: z.cx * scale, cy: z.cy * scale })));

module.exports = { QUALITIES, DEFAULT_QUALITY, isQuality, qualityProblem, qualityOf, recordingOf, lacks, checksOf, encodeArgs, zoomsAt };
