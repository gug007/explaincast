// Narration clips: one clip per line from the video's narrator (the local
// voice, or one of OpenAI's or Google's), cached by model, voice, style and
// text, with word onsets so a beat can land an action on a spoken word (and a
// caption can light the word up).
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");
const { norm, alignWords, gapRuns, heardTable, hideTerms, mentions } = require("./words");
const { userSettings } = require("./settings");
const { wordMs } = require("./language");
const { parseVoice, engineOfModel } = require("./narrators");
const { findModel, isRetired, localDate } = require("./models");
const { KEYS } = require("./keys");

const SILENT_MS = 3000;

// The providers of some accounts in keys.js, each once: "Gemini and OpenAI".
const providers = (accounts) => [...new Set(accounts.filter(Boolean))].map((a) => KEYS[a].name).join(" and ");

// Where the last sentence of `text` starts among its words (norm()), or -1
// for a text of one sentence.
function lastSentenceAt(text) {
  const sentences = text.trim().split(/(?<=[.!?…])\s+/);
  return sentences.length > 1 ? norm(sentences.slice(0, -1).join(" ")).length : -1;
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
    const engine = engineOfModel(model);
    if (engine && voice) return { engine, voice };
  }
  return null;
}

// The video's narrator: the one video.json names; else the one its clips were
// spoken by, since a second narrator would re-speak every line and a re-cut
// can't; else the user's settings.json, read on every run so a change reaches
// agents already running; else EXPLAINCAST_VOICE, which a running agent keeps
// from when it started; else the local voice. `respeak` voices every line
// again, so it lets go of the clips' narrator. `today` (YYYY-MM-DD) says which
// models still work.
function narratorOf({ voice, audioDir, respeak = false, env = process.env, settings, today = localDate() } = {}) {
  if (voice) return parseVoice(voice, today);
  const usual = parseVoice((settings ?? userSettings()).voice || env.EXPLAINCAST_VOICE || "local", today);
  const clips = !respeak && audioDir ? spokenBy(audioDir) : null;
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
// "замок" never matched. A symbol at an entry's edge ends the word itself, so
// ".js" matches in "Node.js".
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const wordRe = (word, flags = "") => {
  const before = /^[\p{L}\p{N}_]/u.test(word) ? "(?<![\\p{L}\\p{N}_])" : "";
  const after = /[\p{L}\p{N}_]$/u.test(word) ? "(?![\\p{L}\\p{N}_])" : "";
  return new RegExp(before + escapeRe(word) + after, `${flags}u`);
};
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
// are timed, so the onsets match what plays. `hide` (video.json) are terms
// that must not leave this Mac in what a cloud voice is sent. `language`
// (language.js) goes to the transcriber, which guesses without it, and paces a
// dry run's estimate. `languageSet` says video.json names it: a transcript made
// without it is then made again, which a guess is no reason for, as it could
// move a take's cues.
function makeVoice({ audioDir, voice: setting, style: styled, respeak = false, tempo = 1, pronounce, heard, hide, language, languageSet = false, env, settings, today = localDate() }) {
  const narrator = narratorOf({ voice: setting, audioDir, respeak, env, settings, today });
  const { engine, voice } = narrator;
  const style = engine.styled ? styled : "";
  const spoken = speaker(pronounce);
  const table = heardTable(heard, pronounce);
  // A voice can swallow a short closing sentence; a clip has to carry every
  // word (in particular the last ones). A word the transcript writes as
  // written rather than as "pronounce" has it said ("LPM" for "l p m") counts.
  // So does a word heard as a few other words, a name the transcript spells
  // its own way ("Loop" as "лоб"): speaking the line again would not change
  // the spelling, only the bill, and the report's voice check notes it. So
  // does a currency's name the transcript wrote as a sign ("$34"). But a last
  // sentence heard only as other words was most likely swallowed, and Whisper
  // made words up in its place ("Then close the window." as "Thank you.").
  function missingWords(line, words) {
    const text = spoken(line.text);
    const aligned = alignWords(text, words, table);
    const last = lastSentenceAt(text);
    const ends = (r) => last > 0 && r.i <= last && r.end === aligned.all.length - 1;
    const runs = gapRuns(aligned).filter((r) => r.kind === "skipped" || r.kind === "differs" || (r.kind === "spelling" && ends(r)));
    const missed = runs.flatMap((r) => aligned.all.slice(r.i, r.end + 1));
    const tailLost = runs.some((r) => r.end >= aligned.all.length - 2);
    return missed.length > aligned.all.length * 0.15 || tailLost ? missed : [];
  }
  fs.mkdirSync(audioDir, { recursive: true });
  const head = tempo === 1 ? `${engine.model}/${voice}` : `${engine.model}/${voice}@${tempo}`;

  // A line's clip, the stamp beside it, and what the stamp says when the clip
  // was spoken for this very text in this style.
  const clipOf = (line) => ({
    wav: path.join(audioDir, `${line.id}.wav`),
    stamp: path.join(audioDir, `${line.id}.txt`),
    key: `${head}\n${style}\n${spoken(line.text)}`,
  });
  const withoutStyle = (stampText) => stampText.split("\n").filter((_, i) => i !== 1).join("\n");

  // Whether the clip on disk does for `line`: "same" when it was spoken for
  // this text, "style" when only the default style changed since (a re-spoken
  // line has a different length and would desync the recorded take), else null.
  // `respeak` speaks even a line whose clip is for this very text, unless the
  // voice would only say it the same way again; a re-cut (`cachedOnly`) never
  // speaks.
  function onDisk(line, cachedOnly = false) {
    if (respeak && engine.respeaks && !cachedOnly) return null;
    const { wav, stamp, key } = clipOf(line);
    if (!fs.existsSync(wav) || !fs.existsSync(stamp)) return null;
    const had = fs.readFileSync(stamp, "utf8");
    if (had === key) return "same";
    return !respeak && withoutStyle(had) === withoutStyle(key) ? "style" : null;
  }

  // `cachedOnly` (a re-cut) never speaks: a line whose clip no longer
  // matches its text stops the run, since the new clip changes the timing.
  async function tts(line, { cachedOnly = false } = {}) {
    const { wav, stamp, key } = clipOf(line);
    const kept = onDisk(line, cachedOnly);
    if (kept === "style") console.log(`audio ${line.id}: keeping the clip spoken with the previous style (--respeak to re-speak)`);
    if (kept) return { wav, cached: true };
    if (cachedOnly) {
      throw new Error(`audio ${line.id}: the line has no clip for its current text; a re-cut never speaks. Run --speak-only to voice it, then --mux-only again, which checks the new clip still fits the take; or put the old text back`);
    }
    const model = findModel(engine.model);
    if (model && isRetired(model, today)) {
      throw new Error(`audio ${line.id}: this video's clips were spoken by ${model.id}, which stopped working on ${model.retires}, so a changed line can't be spoken in the same voice. Run again with --respeak to voice every line with the current narrator`);
    }
    fs.rmSync(path.join(audioDir, `${line.id}.words.json`), { force: true });
    const clip = await engine.speak(spoken(line.text), { voice, style, label: `tts ${line.id}` });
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

  // The transcript on disk, or null. The file is the list of words, or
  // { language, words } when the transcriber was told a language. `stale`: made
  // without the language video.json names, so made again, but not by a re-cut.
  function transcriptOf(line, cachedOnly) {
    const file = path.join(audioDir, `${line.id}.words.json`);
    if (!fs.existsSync(file)) return null;
    const had = JSON.parse(fs.readFileSync(file, "utf8"));
    const stale = languageSet && !engine.englishOnly && had.language !== language;
    return stale && !cachedOnly ? null : { words: had.words ?? had, stale };
  }

  async function words(line, wav, cachedOnly) {
    const file = path.join(audioDir, `${line.id}.words.json`);
    const had = transcriptOf(line, cachedOnly);
    if (had?.stale) console.log(`audio ${line.id}: keeping the transcript made before "language" was "${language}" (--speak-only makes it again)`);
    if (had) return had.words;
    const out = await engine.transcribe(wav, { label: `words ${line.id}`, names: namesIn(line.text, pronounce), language });
    fs.writeFileSync(file, JSON.stringify(language ? { language, words: out } : out));
    return out;
  }

  // A clip that already carries the take's timing is never replaced because
  // the word check disagrees with it; only a fresh clip is spoken again, by a
  // voice that may say it differently the next time.
  async function speak(line, cachedOnly) {
    const heard = [];
    for (let attempt = 1; attempt <= 3; attempt++) {
      const { wav, cached } = await tts(line, { cachedOnly });
      const w = await words(line, wav, cachedOnly);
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
      // Without its stamp a rejected clip is spoken again, by the next try or
      // the next run; the clip itself stays to be listened to.
      fs.rmSync(path.join(audioDir, `${line.id}.txt`), { force: true });
      heard.push(w.map((x) => x.word).join(" "));
      console.log(`audio ${line.id}: clip missed "${missed.join(" ")}", speaking again (${attempt}/3)`);
    }
    throw new Error(`audio ${line.id}: the voice keeps dropping words; rephrase the line.\n  text:  ${spoken(line.text)}\n${heard.map((h, i) => `  try ${i + 1}: ${h}`).join("\n")}\n  the last try is ${path.join(audioDir, `${line.id}.wav`)}; the next run speaks the line again`);
  }

  // What is about to leave this Mac: the text of every line a cloud voice
  // speaks, as written and as said, with the style, and every clip spoken before
  // that has to have its words timed, which carries the line's names again. A
  // "hide" term there stops the run before anything is sent; else it says how
  // much goes. The local voice needs no key and sends nothing.
  function beforeSending(lines, cachedOnly) {
    const speaks = engine.key;
    const times = engine.timedBy ? engine.timedBy() : engine.key;
    const toSpeak = speaks && !cachedOnly ? lines.filter((l) => !onDisk(l)) : [];
    const toTime = times ? lines.filter((l) => onDisk(l, cachedOnly) && !transcriptOf(l, cachedOnly)) : [];
    if (!toSpeak.length && !toTime.length) return;
    const to = providers([toSpeak.length && speaks, times]);
    const terms = hideTerms(hide);
    const found = (text) => terms.filter((t) => mentions(text, t));
    const leaks = [
      ...[...toSpeak, ...toTime].flatMap((l) => found(`${l.text} ${spoken(l.text)}`).map((t) => `line "${l.id}": "${t}"`)),
      ...(toSpeak.length ? found(style || "") : []).map((t) => `the voice's style: "${t}"`),
    ];
    if (leaks.length) {
      throw new Error(`nothing was sent to ${to}: a video.json "hide" term is in what it would be sent\n  ${leaks.join("\n  ")}\nReword it, or take the term out of "hide" if it may leave this Mac`);
    }
    const rest = lines.length - toSpeak.length - toTime.length;
    if (toSpeak.length) console.log(`${to}: ${toSpeak.length} line(s) go there${style ? ", each with the voice's style" : ""}${rest ? `; ${rest} spoken before stay as they are` : ""}`);
    if (toTime.length) console.log(`${providers([times])}: ${toTime.length} clip(s) spoken before go there to have their words timed`);
  }

  // A dry run uses the real length of a line that has been spoken as it stands.
  function hasClip(line) {
    const { stamp, key } = clipOf(line);
    return fs.existsSync(stamp) && fs.existsSync(path.join(audioDir, `${line.id}.words.json`)) && fs.readFileSync(stamp, "utf8") === key;
  }

  // Every narration line as it will play, in order: a spoken clip with its
  // length and word onsets, or a silent pause. Lines are voiced as many at a
  // time as the narrator takes; two lines with one id would share a clip's files, so they stop the
  // run first. `dry` never speaks; `cachedOnly` uses the clips on disk and
  // fails where one is missing. `onLine` hears of each spoken line as it is
  // ready, and whether its clip was already there.
  async function prepare(narration, { dry = false, cachedOnly = false, onLine = () => {} } = {}) {
    const twice = narration.map((l) => l.id).filter((id, i, ids) => ids.indexOf(id) !== i);
    if (twice.length) throw new Error(`narration id "${twice[0]}" is used twice; every line needs its own`);
    for (const line of narration) {
      const no = line.text && engine.cannotSay?.(spoken(line.text));
      if (no) throw new Error(`line "${line.id}": ${no}`);
    }
    if (!dry) beforeSending(narration.filter((l) => l.text), cachedOnly);
    return mapLimit(narration, engine.jobs, async (line) => {
      if (!line.text) return { ...line, ms: line.ms ?? SILENT_MS, silent: true };
      if (dry && !hasClip(line)) {
        const count = line.text.split(/\s+/).length;
        return { ...line, ms: Math.round((count * wordMs(language)) / tempo) + 500 };
      }
      const { wav, words: w, cached } = await speak(line, cachedOnly || dry);
      const ms = durationMs(wav);
      console.log(`audio ${line.id}: ${(ms / 1000).toFixed(2)}s${cached ? " (already spoken)" : ""}`);
      onLine(cached);
      return { ...line, wav, ms, words: w };
    });
  }

  const unspoken = (narration) => narration.filter((l) => l.text && !onDisk(l)).length;

  return { prepare, unspoken, narrator: { engine: engine.name, model: engine.model, voice, kept: !!narrator.kept }, release: async () => engine.release?.() };
}

module.exports = { makeVoice, narratorOf, parseVoice, speaker, namesIn, mapLimit };
