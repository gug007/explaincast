// Puts the captions and the chapters inside the finished MP4, so a video sent
// on its own has both. The picture and the sound are copied as they are.
const fs = require("fs");
const { spawnSync } = require("child_process");

// An MP4 names a language in three letters.
const LETTERS = Object.fromEntries(
  "en eng ru rus uk ukr es spa de deu fr fra it ita pt por nl nld pl pol tr tur cs ces sk slk sl slv hr hrv sr srp bg bul ro ron hu hun el ell sv swe da dan nb nob no nor fi fin et est lv lav lt lit be bel ka kat hy hye kk kaz he heb ar ara fa fas hi hin id ind vi vie th tha ja jpn ko kor zh zho"
    .match(/\S+ \S+/g).map((x) => x.split(" ")),
);

const escaped = (name) => name.replace(/[=;#\\\n]/g, "\\$&");
const chapterFile = (list, totalMs) =>
  [";FFMETADATA1", ...list.map((c, i) => `[CHAPTER]\nTIMEBASE=1/1000\nSTART=${Math.round(c.ms)}\nEND=${Math.round(list[i + 1]?.ms ?? totalMs)}\ntitle=${escaped(c.name)}`), ""].join("\n");

// The boxes an MP4 is made of, between two offsets of `read(offset, length)`.
function* boxes(read, from, to) {
  for (let at = from; at + 8 <= to; ) {
    const head = read(at, 16);
    const long = head.readUInt32BE(0) === 1;
    const end = at + (long ? Number(head.readBigUInt64BE(8)) : head.readUInt32BE(0) || to - at);
    yield { type: head.toString("latin1", 4, 8), body: at + (long ? 16 : 8), end };
    at = end;
  }
}

// ffmpeg marks the first caption track as on, and some players then show it
// unasked. Bit 0 of a track's header is that mark.
function captionsOff(file) {
  const fd = fs.openSync(file, "r+");
  try {
    const read = (at, length) => {
      const b = Buffer.alloc(length);
      fs.readSync(fd, b, 0, length, at);
      return b;
    };
    const within = (box, type) => [...boxes(read, box.body, box.end)].filter((b) => b.type === type);
    const [moov] = within({ body: 0, end: fs.fstatSync(fd).size }, "moov");
    for (const trak of within(moov, "trak")) {
      const [handler] = within(within(trak, "mdia")[0], "hdlr");
      if (read(handler.body + 8, 4).toString("latin1") !== "sbtl") continue;
      const flags = within(trak, "tkhd")[0].body + 3;
      fs.writeSync(fd, Buffer.from([read(flags, 1)[0] & ~1]), 0, 1, flags);
    }
  } finally {
    fs.closeSync(fd);
  }
}

// `srt` or `chapters` ({ ms, name }) may be null. Returns the report's entry;
// a failure leaves the MP4 as it was, with its captions beside it.
function embed({ mp4, srt, chapters, totalMs, language }) {
  const list = chapters?.length > 1 ? chapters : null;
  if (!srt && !list) return null;
  const part = `${mp4}.part`;
  const marks = `${mp4}.chapters`;
  try {
    if (list) fs.writeFileSync(marks, chapterFile(list, totalMs));
    const r = spawnSync("ffmpeg", [
      "-y", "-v", "error", "-i", mp4,
      ...(srt ? ["-i", srt] : []),
      ...(list ? ["-f", "ffmetadata", "-i", marks] : []),
      "-map", "0:v", "-map", "0:a?", ...(srt ? ["-map", "1:0"] : []),
      "-map_metadata", "0", "-map_chapters", list ? (srt ? "2" : "1") : "-1",
      "-c", "copy", "-c:s", "mov_text", "-metadata:s:s:0", `language=${LETTERS[language || "en"] || "und"}`,
      "-movflags", "+faststart", "-f", "mp4", part,
    ], { encoding: "utf8" });
    if (r.status !== 0) throw new Error((r.stderr || r.error?.message || "").trim().split("\n").at(-1));
    if (srt) captionsOff(part);
    fs.renameSync(part, mp4);
    const has = [srt && "captions, off until the viewer turns them on", list && `${list.length} chapters`].filter(Boolean).join(", and ");
    return { level: "OK", check: "inside the MP4", message: has };
  } catch (e) {
    return { level: "WARN", check: "inside the MP4", message: `the captions and chapters are only in the files beside it: ${e.message}` };
  } finally {
    fs.rmSync(part, { force: true });
    fs.rmSync(marks, { force: true });
  }
}

module.exports = { embed };
