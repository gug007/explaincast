// Narration clips: one clip per line from the video's narrator (the local
// voice, macOS's for a language the local voice can't speak, or OpenAI's), cached by model, voice, style and text, with word
// onsets so a beat can land an action on a spoken word (and a caption can
// light the word up).
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");
const { alignWords, gapRuns, heardTable, mentions } = require("./words");
const { userSettings } = require("./settings");
const { wordMs } = require("./language");
const local = require("./local");
const openai = require("./openai");
const apple = require("./apple");

const ENGINES = { local, openai, cloud: openai, apple };
const SILENT_MS = 3000;

// video.json "voice": an engine ("local", "openai", "apple"), one of its
// voices ("af_heart", "marin"), or both ("openai/cedar", "apple/Milena").
function parseVoice(setting) {
  const [first, name, ...rest] = String(setting).trim().split("/");
  const engine = Object.hasOwn(ENGINES, first) ? ENGINES[first] : null;
  if (engine && !rest.length) return { engine, voice: name || engine.voice };
  if (name != null) throw new Error(`"voice" is "local", "openai", "apple", a voice's name, or both as in "openai/cedar" (got "${setting}")`);
  return { engine: local.hasVoice(first) ? local : apple.hasVoice(first) ? apple : openai, voice: first };
}

// Who spoke the clips already in `audioDir`, from their stamps.
function spokenBy(audioDir) {
  let stamps;
  try {
    stamps = fs.readdirSync(audioDir).filter((f) => f.endsWith(".txt"));
  } catch {
    return null;
  }
  for (const f of stamps) {
    const [model, voice] = fs.readFileSync(path.join(audioDir, f), "utf8").split("\n")[0].split("@")[0].split("/");
    const engine = [local, openai, apple].find((e) => e.model === model);
    if (engine && voice) return { engine, voice };
  }
  return null;
}

// The video's narrator: the one video.json names; else the one its clips were
// spoken by, since a second narrator would re-speak every line and a re-cut
// can't; else the user's settings.json, read on every run so a change reaches
// agents already running; else EXPLAINCAST_VOICE, which a running agent keeps
// from when it started; else the local voice. `respeak` voices every line
// again, so it lets go of the clips' narrator. The local voice speaks English
// only, so for a narration in another `language` (language.js) macOS's voice
// for it speaks instead, as free and as private.
function narratorOf({ voice, audioDir, respeak = false, env = process.env, settings, language = null } = {}) {
  const clips = !respeak && audioDir ? spokenBy(audioDir) : null;
  const spoken = (n) => (n.engine === local && n.voice === local.voice && language && language !== "en" ? { engine: apple, voice: apple.voice } : n);
  // macOS's best voice is the one the clips were spoken with, until
  // --respeak, so a voice downloaded since doesn't change a video's lines.
  const same = (n) => (n.engine === apple && n.voice == null && clips?.engine === apple ? clips : n);
  if (voice) return same(spoken(parseVoice(voice)));
  const usual = same(spoken(parseVoice((settings ?? userSettings()).voice || env.EXPLAINCAST_VOICE || "local")));
  const kept = clips && (clips.engine !== usual.engine || clips.voice !== usual.voice);
  return kept ? { ...clips, kept: true } : usual;
}

function durationMs(file) {
  const out = execFileSync(
    "ffprobe",
    ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file],
    { encoding: "utf8" },
  );
  return Math.round(parseFloat(out) * 1000);
}

// `fn` over `items`, at most `limit` at a time, in their order. After a
// failure no new item starts and the running ones finish, so a clip already
// paid for still reaches the disk; then the first error is thrown.
async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  let failed = null;
  const worker = async () => {
    while (!failed && next < items.length) {
      const i = next++;
      try {
        out[i] = await fn(items[i], i);
      } catch (e) {
        failed ??= { e };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, worker));
  if (failed) throw failed.e;
  return out;
}

// video.json "pronounce" swaps a word for how the voice should say it (the
// captions keep the written one); `*word*` marks a highlight, never read aloud.
// A word ends where letters end in any script: \b knows only Latin ones, so
// "замок" never matched.
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const wordRe = (word, flags = "") => new RegExp(`(?<![\\p{L}\\p{N}_])${escapeRe(word)}(?![\\p{L}\\p{N}_])`, `${flags}u`);
function speaker(pronounce = {}) {
  const rules = Object.entries(pronounce).map(([word, say]) => [wordRe(word, "g"), say]);
  return (text) => rules.reduce((t, [re, say]) => t.replace(re, say), text.replace(/\*/g, ""));
}

// The names in a line, as written, for the transcriber to spell them by
// ("Claude", not "clod"): a word with a capital past its sentence's start, a
// digit among letters, or a dot, dash or slash inside, and every word
// "pronounce" respells.
const looksNamed = (w) => (/\p{L}/u.test(w) && /\p{N}/u.test(w)) || /\p{L}[./_-]\p{L}/u.test(w);
function namesIn(text, pronounce) {
  const names = new Set();
  const words = text.replace(/\*/g, "").split(/\s+/).filter(Boolean);
  words.forEach((raw, i) => {
    const w = raw.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "").replace(/['’]s$/u, "");
    if (w.replace(/['’].*$/u, "").length < 2) return;
    const opens = i === 0 || /[.!?:]["'”’)]*$/u.test(words[i - 1]);
    if (/\p{Lu}/u.test(opens ? w.slice(1) : w) || looksNamed(w)) names.add(w);
  });
  for (const word of Object.keys(pronounce || {})) if (wordRe(word).test(text)) names.add(word);
  return [...names].join(", ");
}

// `tempo` speeds a clip up after it is spoken (pitch kept), before its words
// are timed, so the onsets match what plays. `language` (language.js) goes to
// the transcriber; null leaves it to guess. `hide` (video.json) are terms that
// must not leave this Mac in what a cloud voice is sent.
function makeVoice({ audioDir, voice: setting, style: styled, respeak = false, tempo = 1, pronounce, heard, language = null, hide, env, settings }) {
  const narrator = narratorOf({ voice: setting, audioDir, respeak, env, settings, language });
  const { engine } = narrator;
  const voice = engine.resolve ? engine.resolve(narrator.voice, language) : narrator.voice;
  const style = engine.styled ? styled : "";
  const spoken = speaker(pronounce);
  const table = heardTable(heard, pronounce);
  // A voice can swallow a short closing sentence; a clip has to carry every
  // word (in particular the last ones). A word the transcript writes as
  // written rather than as "pronounce" has it said ("LPM" for "l p m") counts.
  // So does a word heard as a few other words, a name the transcript spells
  // its own way ("Loop" as "лоб"): speaking the line again would not change
  // the spelling, only the bill, and the report's voice check notes it.
  function missingWords(line, words) {
    const aligned = alignWords(spoken(line.text), words, table);
    const runs = gapRuns(aligned).filter((r) => r.kind !== "spelling");
    const missed = runs.flatMap((r) => aligned.all.slice(r.i, r.end + 1));
    const tailLost = runs.some((r) => r.end >= aligned.all.length - 2);
    return missed.length > aligned.all.length * 0.15 || tailLost ? missed : [];
  }
  fs.mkdirSync(audioDir, { recursive: true });
  const head = tempo === 1 ? `${engine.model}/${voice}` : `${engine.model}/${voice}@${tempo}`;

  // A clip already spoken for this text stays as it is even after the default
  // style changes: a re-spoken line has a different length and would desync
  // the recorded take. `respeak` re-speaks every line (and needs a new take).
  function keepsSpokenClip(stampText, key) {
    if (stampText === key || respeak) return stampText === key;
    const [had, , ...hadText] = stampText.split("\n");
    const [want, , ...wantText] = key.split("\n");
    return had === want && hadText.join("\n") === wantText.join("\n");
  }

  // Whether the clip on disk does for `line`: "same" when it was spoken for
  // this text, "style" when only the default style changed since, else null.
  // `respeak` speaks even a line whose clip is for this very text, unless the
  // voice would only say it the same way again; a re-cut (`cachedOnly`) never
  // speaks.
  function onDisk(line, cachedOnly = false) {
    const wav = path.join(audioDir, `${line.id}.wav`);
    const stamp = path.join(audioDir, `${line.id}.txt`);
    if ((respeak && engine.respeaks && !cachedOnly) || !fs.existsSync(wav) || !fs.existsSync(stamp)) return null;
    const had = fs.readFileSync(stamp, "utf8");
    const key = `${head}\n${style}\n${spoken(line.text)}`;
    return had === key ? "same" : keepsSpokenClip(had, key) ? "style" : null;
  }

  // `cachedOnly` (a re-cut) never speaks: a line whose clip no longer
  // matches its text stops the run, since the new clip changes the timing.
  async function tts(line, { fresh = false, cachedOnly = false } = {}) {
    const wav = path.join(audioDir, `${line.id}.wav`);
    const stamp = path.join(audioDir, `${line.id}.txt`);
    const key = `${head}\n${style}\n${spoken(line.text)}`;
    const kept = !fresh && onDisk(line, cachedOnly);
    if (kept === "style") console.log(`audio ${line.id}: keeping the clip spoken with the previous style (--respeak to re-speak)`);
    if (kept) return { wav, cached: true };
    if (cachedOnly) {
      throw new Error(`audio ${line.id}: the line has no clip for its current text; a re-cut never speaks. Run --speak-only to voice it, then --mux-only again, which checks the new clip still fits the take; or put the old text back`);
    }
    fs.rmSync(path.join(audioDir, `${line.id}.words.json`), { force: true });
    const clip = await engine.speak(spoken(line.text), { voice, style, label: `tts ${line.id}` });
    sent.speech++;
    sent.characters += spoken(line.text).length;
    if (tempo === 1) {
      fs.writeFileSync(wav, clip);
    } else {
      const rawWav = path.join(audioDir, `${line.id}.raw.wav`);
      fs.writeFileSync(rawWav, clip);
      execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-i", rawWav, "-filter:a", `atempo=${tempo}`, wav]);
      fs.rmSync(rawWav, { force: true });
    }
    fs.writeFileSync(stamp, key);
    return { wav, cached: false };
  }

  async function words(line, wav) {
    const file = path.join(audioDir, `${line.id}.words.json`);
    if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, "utf8"));
    const out = await engine.transcribe(wav, { label: `words ${line.id}`, names: namesIn(line.text, pronounce), language });
    sent.transcriptions++;
    if (engine.sendsTo) sent.seconds += durationMs(wav) / 1000;
    fs.writeFileSync(file, JSON.stringify(out));
    return out;
  }

  // A clip that already carries the take's timing is never replaced because
  // the word check disagrees with it; only a fresh clip is spoken again, by a
  // voice that may say it differently the next time.
  async function speak(line, cachedOnly) {
    const heard = [];
    for (let attempt = 1; attempt <= 3; attempt++) {
      const { wav, cached } = await tts(line, { fresh: attempt > 1, cachedOnly });
      const w = await words(line, wav);
      const missed = missingWords(line, w);
      if (!missed.length) return { wav, words: w, cached };
      if (cached) {
        console.log(`audio ${line.id}: the transcript misses "${missed.join(" ")}"; keeping the clip the take was recorded with`);
        return { wav, words: w, cached };
      }
      if (!engine.respeaks) {
        console.log(`audio ${line.id}: the transcript misses "${missed.join(" ")}"; the report's voice check shows what was heard`);
        return { wav, words: w, cached };
      }
      heard.push(w.map((x) => x.word).join(" "));
      console.log(`audio ${line.id}: clip missed "${missed.join(" ")}", speaking again (${attempt}/3)`);
    }
    // The last clip failed the check too. Without its stamp the next run
    // speaks the line again rather than keeping that clip as if it were good;
    // the clip itself stays to be listened to.
    fs.rmSync(path.join(audioDir, `${line.id}.txt`), { force: true });
    fs.rmSync(path.join(audioDir, `${line.id}.words.json`), { force: true });
    throw new Error(`audio ${line.id}: the voice keeps dropping words; rephrase the line.\n  text:  ${spoken(line.text)}\n${heard.map((h, i) => `  try ${i + 1}: ${h}`).join("\n")}\n  the last try is ${path.join(audioDir, `${line.id}.wav`)}; the next run speaks the line again`);
  }

  // What a cloud voice is about to be sent: the text of every line it speaks,
  // as written and as said, and the style with each. A "hide" term there stops
  // the run before anything leaves this Mac; else it says how much goes.
  const terms = Array.isArray(hide) ? hide.filter((t) => typeof t === "string" && t.trim()) : [];
  function beforeSending(lines, to) {
    const outgoing = lines.filter((l) => !onDisk(l));
    if (!outgoing.length) return;
    const found = (text) => terms.filter((t) => mentions(text, t));
    const leaks = [
      ...outgoing.flatMap((l) => found(`${l.text} ${spoken(l.text)}`).map((t) => `line "${l.id}": "${t}"`)),
      ...found(style || "").map((t) => `the voice's style: "${t}"`),
    ];
    if (leaks.length) {
      throw new Error(`nothing was sent to ${to}: a video.json "hide" term is in what it would be sent\n  ${leaks.join("\n  ")}\nReword it, or take the term out of "hide" if it may leave this Mac`);
    }
    const rest = lines.length - outgoing.length;
    console.log(`${to}: ${outgoing.length} line(s) go there to be voiced and transcribed, each with the voice's style${rest ? `; ${rest} spoken before stay as they are` : ""}`);
  }

  // A dry run uses the real length of a line that has been spoken as it stands.
  function hasClip(line) {
    const stamp = path.join(audioDir, `${line.id}.txt`);
    return fs.existsSync(stamp) && fs.existsSync(path.join(audioDir, `${line.id}.words.json`)) && fs.readFileSync(stamp, "utf8") === `${head}\n${style}\n${spoken(line.text)}`;
  }

  // Every narration line as it will play, in order: a spoken clip with its
  // length and word onsets, or a silent pause. Lines are voiced as many at a
  // time as the narrator takes; two lines with one id would share a clip's files, so they stop the
  // run first. `dry` never speaks; `cachedOnly` uses the clips on disk and
  // fails where one is missing.
  async function prepare(narration, { dry = false, cachedOnly = false } = {}) {
    const twice = narration.map((l) => l.id).filter((id, i, ids) => ids.indexOf(id) !== i);
    if (twice.length) throw new Error(`narration id "${twice[0]}" is used twice; every line needs its own`);
    for (const line of narration) {
      const no = line.text && engine.cannotSay?.(spoken(line.text));
      if (no) throw new Error(`line "${line.id}": ${no}`);
    }
    if (engine.sendsTo && !dry && !cachedOnly) beforeSending(narration.filter((l) => l.text), engine.sendsTo);
    return mapLimit(narration, engine.jobs, async (line) => {
      if (!line.text) return { ...line, ms: line.ms ?? SILENT_MS, silent: true };
      if (dry && !hasClip(line)) {
        const count = line.text.split(/\s+/).length;
        return { ...line, ms: Math.round((count * wordMs(language)) / tempo) + 500 };
      }
      const { wav, words: w, cached } = await speak(line, cachedOnly || dry);
      const ms = durationMs(wav);
      console.log(`audio ${line.id}: ${(ms / 1000).toFixed(2)}s${cached ? " (already spoken)" : ""}`);
      return { ...line, wav, ms, words: w };
    }).finally(() => engine.sendsTo && logSent(engine.sendsTo));
  }

  // The calls a cloud voice was paid for in this run, failed runs included:
  // said, and added to <video>/audio/calls.log, a line a run, to set against
  // the account's usage page.
  const sent = { speech: 0, transcriptions: 0, characters: 0, seconds: 0 };
  function logSent(to) {
    if (!sent.speech && !sent.transcriptions) return;
    const seconds = Math.round(sent.seconds);
    console.log(`${to}: ${sent.speech} speech call(s) for ${sent.characters} characters and ${sent.transcriptions} transcription call(s) for ${seconds} s of audio this run (each run adds a line to audio/calls.log)`);
    fs.appendFileSync(path.join(audioDir, "calls.log"), `${new Date().toISOString()} ${engine.name} speech=${sent.speech} characters=${sent.characters} transcriptions=${sent.transcriptions} audio_s=${seconds}\n`);
  }

  return { prepare, narrator: { engine: engine.name, voice, kept: !!narrator.kept }, release: async () => engine.release?.() };
}

module.exports = { makeVoice, narratorOf, speaker, namesIn, mapLimit };
