// Text recognition on a Mac: macOS's own, Vision (ocr.swift).
const { execFileSync } = require("child_process");
const { helper } = require("./helpers");
const { LATIN, languageFor, piecesOf } = require("./alphabets");

// Vision reads these however it is asked, but for the ð and ə of the two left
// out, and the ones after them only when asked. A macOS may lack some.
const UNASKED = [...LATIN.filter((name) => name !== "isl" && name !== "aze"), "rus", "ukr"];
const ASKED = { chi_sim: "zh-Hans", chi_tra: "zh-Hant", jpn: "ja-JP", kor: "ko-KR", tha: "th-TH", ara: "ar-SA", hin: "hi-IN" };

let supported;
const isSupported = (code) => (supported ??= execFileSync(helper("ocr"), ["--languages"], { encoding: "utf8" }).split(/\s+/)).includes(code);

function nameFor(piece) {
  const name = languageFor(piece, [...UNASKED, ...Object.keys(ASKED)]);
  return name in ASKED && !isSupported(ASKED[name]) ? undefined : name;
}

const readingsFor = (terms = []) => [...new Set(["en-US", ...terms.flatMap(piecesOf).map((piece) => ASKED[nameFor(piece)]).filter(Boolean)])];
const unreadable = (terms) => terms.filter((term) => piecesOf(term).some((piece) => nameFor(piece) === undefined));

const commandFor = (language, terms) => [helper("ocr"), readingsFor(terms).join(",")];

module.exports = { readingsFor, unreadable, commandFor };
