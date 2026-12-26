// node make.js <video folder or slug> [flags], run by take.sh after preflight.js.
// Records a take into _takes/ (takes.js), then renders the MP4, its captions,
// chapters and thumbnail, and checks it (qa.js).
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawn, spawnSync } = require("child_process");
const { parseCli, videoDir } = require("./cli");
const { OUT, ZOOM, frameFor } = require("./layout");
const { recordTake, renderTimelineCards, GAP_MS, LEAD_MS, TAIL_MS } = require("./record");
const { cardLook, renderThumbnail } = require("./cards");
const { videoGraph, frameAssets, frameBox, editZooms, CAPTURE_IN, SCREENCAST_IN } = require("./compose");
const { keyBadges, renderKeyBadges } = require("./keycaps");
const { makeVoice } = require("./voice");
const { DEFAULT_BED, RATE, soundtrack } = require("./mix");
const { beginTake, failTake, promote, finishDryTake, takeKey, dryTakeFor, useDryTake, currentTakeFor } = require("./takes");
const { exitOnSignals, runTeardown, onTeardown } = require("./teardown");
const { fitLines } = require("./fit");
const { lintDir, youtubeTodo } = require("./lint");
const { writeCaptions } = require("./captions");
const { chapters, chaptersText, mmss } = require("./chapters");
const { runQa } = require("./qa");
const { planEdit, renderEdit, BADGE_AT } = require("./edit");
const { renderVertical } = require("./vertical");
const { renderCover } = require("./cover");
const { chooseCover } = require("./coverpick");
const { audienceOf } = require("./audience");
const { lookOf } = require("./look");
const { qualityOf, recordingOf, lacks, encodeArgs, zoomsAt } = require("./quality");
const { setHeard } = require("./words");
const { languageOf, languageProblem, isLanguage, wordsFor } = require("./language");

const ROOT = process.env.EXPLAINCAST_DIR || path.join(os.homedir(), "Movies/explaincast");
let o, DIR;
try {
  const cli = parseCli(process.argv.slice(2), { script: "make.js" });
  o = cli.o;
  DIR = videoDir(cli.video, ROOT);
} catch (e) {
  console.error(e.message);
  process.exit(2);
}
const slug = path.basename(DIR);
const DEFAULT_STYLE =
  "Talk like a real person casually showing a colleague how something works, over their shoulder: relaxed, natural, everyday intonation with small pauses. Not a voiceover artist or announcer, no over-enunciation, moderate pace. Keep every word crisp and easy to catch.";
const MUSIC_UNDER_VOICE_LU = 14;
// Every narrator sounds alike: clips evened out, treble shelved to one
// brightness.
const VOICE_SHAPE = { level: true, brightness: -16.5 };

const video = JSON.parse(fs.readFileSync(path.join(DIR, "video.json"), "utf8"));
const audience = audienceOf(video);
setHeard(video.heard, video.pronounce);
const dry = !!o["no-audio"];
const muxOnly = !!o["mux-only"];
const checkOnly = !!o.check;
const audioDir = path.join(DIR, "audio");
const wantsMusic = video.music ?? audience.music;
const music = wantsMusic === false ? null : typeof wantsMusic === "string" ? path.resolve(DIR, wantsMusic) : DEFAULT_BED;
const language = languageOf(video);
const voice = makeVoice({ audioDir, voice: video.voice, style: video.style || DEFAULT_STYLE, respeak: !!o.respeak, pronounce: video.pronounce, heard: video.heard, hide: video.hide, language, languageSet: isLanguage(video.language) });
const PROVIDER = { openai: "OpenAI's", google: "Google's" };
const NARRATOR = `${voice.narrator.voice}, ${voice.narrator.engine === "local" ? "the local voice" : `${PROVIDER[voice.narrator.engine]} ${voice.narrator.model}`}`;
// Printed with every result, for the reply to pass on.
const BETTER_VOICE = 'better audio: the cloud voice sounds more natural than the local one. Set "voice": "openai" in video.json and take again; it needs an OpenAI API key (https://github.com/gug007/explaincast#voice)';
const frame = frameFor(video);
const quality = qualityOf(video);
const recording = recordingOf(video);
const captureIn = video.target.type === "web" ? SCREENCAST_IN : CAPTURE_IN;
// The cards', thumbnail's and canvas's look: explaincast's own, or video.json
// "look" (look.js). Read when the render starts, so --mux-only applies a change.
let look;
// What moves with a take when a newer one replaces it.
const MEDIA = ["record.mkv", "timeline.json", `${slug}.mp4`, `${slug}-vertical.mp4`, `${slug}.srt`, `${slug}.vtt`, "transcript.txt", "chapters.txt", "youtube.txt", "cards", "cards-vertical", "qa"];
// The current take and its render.
const P = { raw: path.join(DIR, "record.mkv"), timeline: path.join(DIR, "timeline.json"), mp4: path.join(DIR, `${slug}.mp4`), vertical: path.join(DIR, `${slug}-vertical.mp4`) };

// A clean dry run on the real clips, made from the same script, clips and
// page, is the take this one would record again; the render uses it as it is.
const SAME = `the same ${video.target.file ? "video.json, beats.js, clips and page" : "video.json, beats.js and clips"}`;
const FRESH = "--fresh records a new one, as after a change to the app or its data";
function useDryRun(key) {
  const kept = dryTakeFor(DIR, key, recording);
  if (!kept) return false;
  const min = Math.round((Date.now() - fs.statSync(kept.timeline).mtimeMs) / 60000);
  const { archived } = useDryTake(DIR, kept, MEDIA);
  console.log(`take ${kept.id}: the dry run ${min ? `${min} min ago` : "just now"} recorded ${SAME} with no warnings, so it is the take (${FRESH})`);
  if (archived) console.log(`the previous take moved to ${archived}`);
  return true;
}

// The current take, recorded from the same script, clips and page with no
// warnings, is rendered again as it is: a change to the render's keys, a
// line's chapter or a "heard" entry that moves no cue needs no new recording.
function useCurrentTake(key) {
  const current = currentTakeFor(DIR, key, recording);
  if (!current) {
    const lesser = currentTakeFor(DIR, key);
    if (lesser) console.log(`take ${lesser.take} ${lacks(lesser, recording)}, so ${quality.name} quality records again`);
    return false;
  }
  console.log(`take ${current.take}: recorded from ${SAME} with no warnings, so it renders again without recording (${FRESH})`);
  return true;
}

function printFound(level, list = []) {
  for (const x of list) console.log(`  ${level} (${x.kind}${x.line ? `, line ${x.line}` : ""}): ${x.message}`);
}

// --check: the beats without recording or the narration's waits (record.js
// `check`). Exits 0 when it found nothing, 1 when a beat failed, 3 on warnings.
async function check(lines) {
  const beats = require(path.join(DIR, "beats.js"));
  const shot = path.join(DIR, "check-error.jpg");
  fs.rmSync(shot, { force: true });
  const started = Date.now();
  let t;
  try {
    t = await recordTake({ video, dir: DIR, lines, beats, errorShot: shot, pace: audience.pace, check: true });
  } catch (e) {
    const where = e.partial?.failedLine ? ` in "${e.partial.failedLine}"` : "";
    console.log(`check: failed${where} after ${((Date.now() - started) / 1000).toFixed(1)} s: ${e.message}`);
    if (fs.existsSync(shot)) console.log(`check: the screen when it failed -> ${shot}`);
    return 1;
  }
  const warnings = t.warnings || [];
  printFound("warning", warnings);
  printFound("note", t.notes);
  const unvoiced = lines.filter((l) => !l.silent && !l.wav).length;
  const found = warnings.length ? `${warnings.length} warning(s) to fix` : "nothing to fix";
  console.log(`check: ${found}, in ${((Date.now() - started) / 1000).toFixed(1)} s for a ${(t.totalMs / 1000).toFixed(1)} s take${unvoiced ? `; ${unvoiced} line(s) not voiced yet use estimated lengths, so their cues are not checked` : ""}`);
  return warnings.length ? 3 : 0;
}

// A web recording starts with the check, in a process of its own so the
// take's beats.js starts fresh. A failure stops it before recording, and so
// does a warning before a dry run, which would not be kept with one. A window
// take checks only when asked (--check), since a check drives the real pointer
// too, and a quick one is over about as soon as a check.
async function checkFirst() {
  const child = spawn(process.execPath, [__filename, DIR, "--check"], { stdio: ["ignore", "pipe", "inherit"] });
  let rest = "";
  child.stdout.on("data", (d) => {
    const lines = (rest + d).split("\n");
    rest = lines.pop();
    for (const l of lines) if (!/^audio \S+: [\d.]+s \(already spoken\)$/.test(l)) console.log(l);
  });
  const status = await new Promise((r) => child.on("close", (code, signal) => r(code ?? signal)));
  if (rest) console.log(rest);
  if (status === 0) return;
  if (status === 3 && !dry) return console.log("check: recording anyway, since a take with warnings still renders; fix them for a clean one");
  throw new Error(`stopped before ${dry ? "the dry run" : "recording"}: fix what the check found and run it again (--no-check ${dry ? "runs it" : "records"} anyway)`);
}

async function record(lines) {
  const key = takeKey(DIR, video, lines);
  if (!dry && !o.fresh && (useCurrentTake(key) || useDryRun(key))) return;
  if (!o["no-check"] && video.target.type === "web" && !recording.quick) await checkFirst();
  const beats = require(path.join(DIR, "beats.js"));
  const framesDir = path.join(DIR, "frames");
  fs.rmSync(framesDir, { recursive: true, force: true });
  fs.mkdirSync(framesDir, { recursive: true });
  const take = beginTake(DIR, { dry });
  console.log(`take ${take.id} -> ${take.folder}`);
  const interrupted = onTeardown(() => failTake(take, new Error("interrupted (Ctrl-C or a kill signal)")));
  let timeline;
  try {
    timeline = await recordTake({ video, dir: DIR, lines, beats, raw: take.raw, framesDir, errorShot: path.join(take.folder, "error.jpg"), pace: audience.pace, quick: recording.quick });
  } catch (e) {
    interrupted();
    take.partial = e.partial;
    const where = failTake(take, e);
    console.error(`the take failed${e.partial?.failedLine ? ` in "${e.partial.failedLine}"` : ""}; its log, partial timeline and last screen are in ${where}; the current take is untouched`);
    throw e;
  }
  interrupted();
  timeline.take = take.id;
  // Every line on its real clip and no warnings: the dry run is the take.
  const keep = dry && lines.every((l) => l.silent || l.wav) && !timeline.warnings?.length;
  timeline.key = key;
  if (keep) timeline.reuse = true;
  fs.writeFileSync(take.timeline, JSON.stringify(timeline, null, 2));
  console.log(`recorded ${(timeline.totalMs / 1000).toFixed(1)}s${timeline.quick ? ` in ${(timeline.quick.realMs / 1000).toFixed(1)} s, without the waits where nothing moves` : ""} (${voice.narrator.voice})`);
  printFound("warning", timeline.warnings);
  if (dry) {
    finishDryTake(take, { keep });
    if (keep) console.log(`dry run kept: the next take renders this recording instead of recording again, while it has ${SAME}`);
    return;
  }
  const archived = promote(DIR, take, MEDIA);
  if (archived) console.log(`the previous take moved to ${archived}`);
}

// The topic cards as clips, rendered once per take (or again when their files
// are gone or the card's look has changed since).
async function ensureCards() {
  const timeline = JSON.parse(fs.readFileSync(P.timeline, "utf8"));
  const want = cardLook(look, quality.scale);
  const have = timeline.cardLook === want && timeline.cardFiles?.length === (timeline.cards || []).length && timeline.cardFiles.every((f) => fs.existsSync(f));
  if (have) return;
  timeline.cardFiles = await renderTimelineCards(timeline, DIR, look, quality);
  timeline.cardLook = want;
  fs.writeFileSync(P.timeline, JSON.stringify(timeline, null, 2));
  console.log(`cards: ${timeline.cardFiles.length} clip(s)`);
}

// The soundtrack for clips at their times: the bed fades in over the opening
// and out over the closing card. `base` is the first clip's input index.
function mixFor(clips, totalMs, base = 0) {
  const bed = music && fs.existsSync(music) ? music : null;
  if (music && !bed) console.log(`no music: ${music} is missing${music === DEFAULT_BED ? " (preflight.js downloads it)" : ""}`);
  return soundtrack({ clips, base, bed, totalMs, underLu: MUSIC_UNDER_VOICE_LU, fadeInS: 2.5, fadeOutS: 2, voice: VOICE_SHAPE });
}

// The straight render of the take into `file`. Without `audio` it is picture
// only and nearly lossless, for the edit to cut and encode once more.
async function mux(lines, { file, audio = true }) {
  const timeline = JSON.parse(fs.readFileSync(P.timeline, "utf8"));
  const fit = fitLines(timeline, lines);
  for (const n of fit.notes) console.log(n);
  if (fit.errors.length) throw new Error(fit.errors.join("\n"));
  const { totalMs } = timeline;
  const spoken = timeline.lines.map((t) => ({ ...t, line: lines.find((l) => l.id === t.id) })).filter((t) => !t.line.silent);
  const zooms = editZooms(timeline.zooms || [], video.zooms, (m) => console.log(m));
  if (zooms.some((z) => z.id)) console.log(`zooms: ${zooms.map((z) => z.id).join(" ")} (video.json "zooms" adjusts one by id)`);
  const { out, zoom } = quality;
  const box = frameBox(out, frame, zoom);
  const assets = await frameAssets(path.join(path.dirname(DIR), "_frame"), { out, frame: { ...frame, zoom }, box, look });
  const keys = video.keys === false ? [] : keyBadges(timeline.keys, { totalMs });
  const keyFiles = await renderKeyBadges(path.join(path.dirname(DIR), "_frame"), keys, { scale: quality.scale });
  if (keys.length) console.log(`keys: ${keys.length} badge(s) (video.json "keys": false leaves them out)`);
  const graph = videoGraph({ ...assets, out, box, cards: timeline.cards || [], cardFiles: timeline.cardFiles || [], zooms: zoomsAt(zooms, quality), keys, keyFiles, totalMs, take: P.raw, captureIn });
  const inputs = ["-i", P.raw, ...graph.inputs];
  let filter = graph.filter;
  const maps = ["-map", graph.label];
  if (audio) {
    const sound = mixFor(spoken.map((t) => ({ id: t.id, wav: t.line.wav, startMs: t.startMs })), totalMs, 1 + graph.count);
    inputs.push(...sound.inputs);
    filter = `${filter};${sound.filter}`;
    maps.push("-map", "[a]");
  }
  const argv = [
    "-y", ...inputs,
    "-filter_complex", filter,
    ...maps,
    ...encodeArgs(quality, { master: !audio }), "-pix_fmt", "yuv420p", "-r", "30", ...graph.tags,
    ...(audio ? ["-c:a", "aac", "-b:a", "192k", "-ar", String(RATE)] : ["-an"]),
    "-t", (totalMs / 1000).toFixed(3),
    "-movflags", "+faststart",
    "-f", "mp4", file,
  ];
  const r = spawnSync("ffmpeg", argv, { stdio: ["ignore", "ignore", "pipe"], encoding: "utf8", maxBuffer: 1 << 26 });
  if (r.status !== 0) {
    fs.rmSync(file, { force: true });
    throw new Error(`ffmpeg failed (${r.error?.code || r.signal || `exit ${r.status}`}):\n${(r.stderr || "").slice(-2000)}`);
  }
  return timeline;
}

// A finished render replaces the MP4 only once it is complete.
function placeMp4(part) {
  fs.renameSync(part, P.mp4);
  console.log(`muxed -> ${P.mp4}`);
}

// The straight render, or with long waits, the edit of it (edit.js). Returns
// the timeline as the MP4 plays it.
async function render(lines) {
  const taken = JSON.parse(fs.readFileSync(P.timeline, "utf8"));
  const plan = planEdit({ timeline: taken, video });
  const part = `${P.mp4}.part`;
  if (!plan) {
    await mux(lines, { file: part });
    placeMp4(part);
    return taken;
  }
  const work = path.join(DIR, ".edit");
  const straight = path.join(work, "straight.mp4");
  fs.mkdirSync(work, { recursive: true });
  try {
    await mux(lines, { file: straight, audio: false });
    const edited = await renderEdit({
      src: straight,
      out: part,
      plan,
      timeline: taken,
      clips: lines,
      mix: (clips, totalMs) => mixFor(clips, totalMs),
      badgeDir: path.join(path.dirname(DIR), "_frame"),
      workDir: work,
      size: quality.out,
      badgeAt: { ...BADGE_AT, scale: quality.scale },
      quality,
    });
    placeMp4(part);
    return edited;
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
    fs.rmSync(part, { force: true });
  }
}

// video.json "vertical": the 9:16 cut beside the MP4 (vertical.js), from the
// same take, zooms, key badges and edit. Returns what the report says of it.
async function makeVertical(lines) {
  const taken = JSON.parse(fs.readFileSync(P.timeline, "utf8"));
  const frameDir = path.join(path.dirname(DIR), "_frame");
  const keys = video.keys === false ? [] : keyBadges(taken.keys, { totalMs: taken.totalMs });
  try {
    const made = await renderVertical({
      dir: DIR,
      file: P.vertical,
      take: P.raw,
      timeline: taken,
      lines,
      video,
      look,
      box: frameBox(OUT, frame, ZOOM),
      captureIn,
      zooms: editZooms(taken.zooms || [], video.zooms),
      keys,
      keyFiles: await renderKeyBadges(frameDir, keys),
      plan: planEdit({ timeline: taken, video }),
      mix: (clips, totalMs) => mixFor(clips, totalMs),
      audioFrom: P.mp4,
      badgeDir: frameDir,
      quality,
    });
    const landscape = Number(spawnSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", P.mp4], { encoding: "utf8" }).stdout) * 1000;
    const off = Math.abs(made.ms - landscape);
    if (off > 200) return { level: "WARN", check: "vertical", message: `${made.file} runs ${(made.ms / 1000).toFixed(1)} s, ${(off / 1000).toFixed(1)} s off the landscape MP4` };
    return { level: "OK", check: "vertical", message: `1080x1920, ${(made.ms / 1000).toFixed(1)} s like the landscape MP4 -> ${made.file}` };
  } catch (e) {
    console.error(`vertical: ${e.message}`);
    return { level: "FAIL", check: "vertical", message: `the vertical cut failed: ${e.message.split("\n")[0]}` };
  }
}

// A paste-ready description for a public upload.
function writeYoutube(list) {
  const y = video.youtube;
  if (!y) return;
  const say = wordsFor(language);
  const text = [video.title, "", ...(y.hook || []), "", ...(y.learn?.length ? [say.learn, ...y.learn.map((l) => `- ${l}`), ""] : []), ...(list.length >= 3 ? [say.chapters, chaptersText(list)] : []), `${say.tags} ${(y.tags || []).join(", ")}`];
  fs.writeFileSync(path.join(DIR, "youtube.txt"), `${text.join("\n")}\n`);
}

// Captions, chapters and the thumbnail beside the MP4, then the checks.
// `timeline` is the MP4's (edited when there is an edit), `taken` the take's,
// and `vertical` the report's entry for the vertical cut, when there is one.
// What a public upload would trip on goes into the report with the rest.
async function finish(lines, timeline, taken, vertical) {
  const srt = P.mp4.replace(/\.mp4$/, ".srt");
  const caps = writeCaptions(srt, timeline, lines, video);
  console.log(`captions: ${caps.cues} -> ${srt}, ${caps.vtt}; transcript -> ${caps.transcript}`);
  const more = vertical ? [vertical] : [];
  if (audience.chapters) {
    const spoken = Object.fromEntries(lines.filter((l) => l.words?.length).map((l) => [l.id, { last: l.words.at(-1).end * 1000 }]));
    const ch = chapters(timeline, video, spoken);
    if (ch.list.length > 1) {
      fs.writeFileSync(path.join(DIR, "chapters.txt"), chaptersText(ch.list));
      console.log(`chapters: ${ch.list.map((c) => c.name).join(" | ")}`);
    }
    if (audience.name === "public") {
      if (ch.problems.length) more.push(...ch.problems.map((p) => ({ level: "WARN", check: "chapters", message: p })));
      else more.push({ level: "OK", check: "chapters", message: `${ch.list.length} chapters from 0:00, each 10 s or more` });
      writeYoutube(ch.list);
    }
  }
  if (audience.name === "public" && youtubeTodo(video)) more.push({ level: "WARN", check: "youtube", message: 'video.json "youtube" still has TODO placeholders, and youtube.txt carries them' });
  const opener = (timeline.cards || []).find((c) => c.first && !c.hold);
  const thumbnail = video.cover || (audience.thumbnail && opener) ? await makeThumbnail(path.join(DIR, "thumbnail.jpg"), opener?.title || video.title, taken) : null;
  runQa({ dir: DIR, mp4: P.mp4, raw: P.raw, timeline, video, quality: `${quality.name}, ${quality.out.width}x${quality.out.height}`, privacy: audience.privacy, lines, zooms: taken.zooms, thumbnail, more });
}

// thumbnail.jpg: video.json's "cover" as written, "card" for the opening
// card's words alone, and otherwise those words beside the window at the
// take's best still (coverpick.js). `taken` is the take's timeline. Returns
// what it drew, for the report.
async function makeThumbnail(file, words, taken) {
  const draw = (cover) => renderCover({ cover, raw: P.raw, timeline: taken, frame, file, captureIn, look });
  let made;
  if (video.cover === "card") {
    await renderThumbnail(words, file, OUT, look);
    made = { file, from: "the opening card (video.json cover)" };
  } else if (video.cover) {
    await draw(video.cover);
    made = { file, from: "video.json cover", cover: video.cover };
  } else {
    const zooms = editZooms(taken.zooms || [], video.zooms);
    let picked = null;
    try {
      picked = chooseCover({ raw: P.raw, timeline: taken, video, words, zooms, captureIn });
    } catch (e) {
      console.log(`thumbnail: could not look through the take for a still (${e.message})`);
    }
    const passedOver = (picked?.ranked || []).filter((m) => m.skip).map((m) => `${m.line} at ${mmss(m.ms)}: ${m.skip}`);
    if (picked?.cover) {
      await draw(picked.cover);
      const { pick } = picked;
      const where = pick.why === "line end" ? `the end of line "${pick.line}"` : `${pick.why} in line "${pick.line}"`;
      made = { file, from: "picked from the take", cover: picked.cover, moment: `${where}, ${mmss(pick.ms)} into the take`, ...(passedOver.length && { passedOver }) };
      console.log(`thumbnail: the window at ${made.moment} (best of ${picked.ranked.length} stills); set video.json "cover" to choose another, as in ${JSON.stringify(picked.cover)}`);
    } else {
      await renderThumbnail(words, file, OUT, look);
      made = { file, from: "the opening card: no still of the take would do", ...(passedOver.length && { passedOver }) };
      console.log(`thumbnail: no still of the take would do, so it is the opening card${passedOver.length ? ` (${passedOver.join("; ")})` : ""}`);
    }
  }
  console.log(`thumbnail -> ${file}`);
  return made;
}

function voiceNote() {
  console.log(`voice: ${NARRATOR}${voice.narrator.kept ? ' (kept from this video\'s clips; "voice" in video.json or --respeak changes it)' : ""}`);
  if (voice.narrator.engine === "local") console.log(BETTER_VOICE);
}

(async () => {
  exitOnSignals();
  if (checkOnly && (o["speak-only"] || muxOnly || o["no-check"])) throw new Error("--check records nothing, so it goes without --speak-only, --mux-only and --no-check");
  if (o["speak-only"] && video.narration.some((l) => /\bTODO\b/.test(l.text || ""))) throw new Error("the narration still has TODO placeholders; a clip would speak them");
  if (!muxOnly && !o["speak-only"]) {
    const lint = lintDir(DIR);
    for (const w of lint.warnings) console.log(`lint: ${w}`);
    if (lint.errors.length) throw new Error(`the video has mistakes to fix before a take:\n  ${lint.errors.join("\n  ")}`);
  }
  const wrongLanguage = languageProblem(video.language);
  if (wrongLanguage) throw new Error(wrongLanguage);
  const lines = await voice.prepare(video.narration, { dry: dry || checkOnly, cachedOnly: muxOnly }).finally(() => voice.release());
  if (checkOnly) {
    process.exitCode = await check(lines);
    return runTeardown();
  }
  if (o["speak-only"]) {
    const { gapMs = GAP_MS, leadMs = LEAD_MS, tailMs = TAIL_MS } = audience.pace;
    const ms = lines.reduce((sum, l) => sum + l.ms + gapMs, leadMs + tailMs);
    console.log(`about ${(ms / 1000).toFixed(1)} s in all; a dry run now uses these lengths`);
    return voiceNote();
  }
  if (!muxOnly) await record(lines);
  if (dry) return;
  look = lookOf(video.look, DIR);
  if (look.brand) console.log(`look: video.json "look" (${Object.keys(video.look).join(", ")})`);
  const short = lacks(JSON.parse(fs.readFileSync(P.timeline, "utf8")), recording);
  console.log(`quality: ${quality.name}, ${quality.out.width}x${quality.out.height}${short ? `, though this take ${short}; a run without --mux-only records it for ${quality.name} quality` : ""}`);
  await ensureCards();
  const timeline = await render(lines);
  const vertical = video.vertical ? await makeVertical(lines) : null;
  const taken = JSON.parse(fs.readFileSync(P.timeline, "utf8"));
  await finish(lines, timeline, taken, vertical);
  voiceNote();
  if (vertical && vertical.level !== "FAIL") console.log(`vertical -> ${P.vertical}`);
  console.log(`done -> ${P.mp4}`);
})().catch(async (e) => {
  console.error(e.stack && !/^Error: /.test(String(e)) ? e.stack : e.message || e);
  await runTeardown();
  process.exit(1);
});
