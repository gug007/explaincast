// The letters names are written in: which language, by Tesseract's name for it,
// a name is read in, and how what was read compares with the name.
const once = (make) => {
  let made;
  return () => (made ??= make());
};

// Every character a two-byte encoding holds between these lead and trail bytes.
function charactersOf(encoding, [fromLead, toLead], [fromTrail, toTrail]) {
  const decoder = new TextDecoder(encoding);
  const held = new Set();
  for (let lead = fromLead; lead <= toLead; lead++) {
    for (let trail = fromTrail; trail <= toTrail; trail++) for (const c of decoder.decode(Uint8Array.of(lead, trail))) held.add(c);
  }
  return held;
}
// Han characters look alike to Unicode, but each of these encodings has only
// the ones its language writes: 张 is simplified, 張 traditional, 沢 Japanese.
const simplified = once(() => charactersOf("gbk", [0xb0, 0xf7], [0xa1, 0xfe]));
const traditional = once(() => charactersOf("big5", [0xa4, 0xf9], [0x40, 0xfe]));
const japanese = once(() => charactersOf("euc-jp", [0xb0, 0xf4], [0xa1, 0xfe]));

const isIn = (script) => (letter) => new RegExp(`\\p{sc=${script}}`, "u").test(letter);
const oneOf = (letters) => (letter) => letters.test(letter);

// Whether a language's data reads a letter beyond English's 26. The first that
// reads all of a name's is the one it is read in. Tesseract has more languages,
// but read a test name wrong in Kazakh, Lao, Amharic and Malayalam.
const READS = {
  deu: oneOf(/[äöüß]/),
  fra: oneOf(/[àâæçéèêëîïôœùûüÿ]/),
  spa: oneOf(/[áéíñóúü]/),
  por: oneOf(/[áâãàçéêíóôõú]/),
  ita: oneOf(/[àèéìíîòóùú]/),
  cat: oneOf(/[àçèéíïòóúü]/),
  swe: oneOf(/[åäöé]/),
  dan: oneOf(/[æøåé]/),
  pol: oneOf(/[ąćęłńóśźż]/),
  ces: oneOf(/[áčďéěíňóřšťúůýž]/),
  slk: oneOf(/[áäčďéíĺľňóôŕšťúýž]/),
  hrv: oneOf(/[čćđšž]/),
  hun: oneOf(/[áéíóöőúüű]/),
  ron: oneOf(/[ăâîșşțţ]/),
  tur: oneOf(/[âçğıîöşüû]/),
  aze: oneOf(/[çəğıöşü]/),
  est: oneOf(/[äõöüšž]/),
  lav: oneOf(/[āčēģīķļņšūž]/),
  lit: oneOf(/[ąčęėįšųūž]/),
  isl: oneOf(/[áæðéíóöúýþ]/),
  vie: oneOf(/[àáảãạăằắẳẵặâầấẩẫậđèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵ]/),
  rus: oneOf(/[а-яё]/),
  ukr: oneOf(/[а-щьюяґєії]/),
  bel: oneOf(/[а-зй-шыьэюяёіў]/),
  bul: oneOf(/[а-ъьюя]/),
  srp: oneOf(/[а-ик-шђјљњћџ]/),
  mkd: oneOf(/[а-ик-шѓѕјљњќџ]/),
  ell: isIn("Greek"),
  hye: isIn("Armenian"),
  kat: isIn("Georgian"),
  heb: isIn("Hebrew"),
  ara: oneOf(/[ء-ي]/),
  fas: oneOf(/[ء-يپچژکگی]/),
  urd: isIn("Arabic"),
  chi_sim: (letter) => simplified().has(letter),
  chi_tra: (letter) => traditional().has(letter),
  jpn: (letter) => /[\p{sc=Hira}\p{sc=Kana}々]/u.test(letter) || japanese().has(letter),
  kor: isIn("Hangul"),
  tha: isIn("Thai"),
  khm: isIn("Khmer"),
  mya: isIn("Myanmar"),
  hin: isIn("Devanagari"),
  ben: isIn("Bengali"),
  pan: isIn("Gurmukhi"),
  guj: isIn("Gujarati"),
  tam: isIn("Tamil"),
  tel: isIn("Telugu"),
  kan: isIn("Kannada"),
  sin: isIn("Sinhala"),
  div: isIn("Thaana"),
};

const lettersOf = (name) => [...name.normalize("NFKC").toLowerCase()].filter((c) => /\p{L}/u.test(c) && !/\p{sc=Common}/u.test(c));
const isLatin = (name) => lettersOf(name).every(isIn("Latin"));
const LATIN = Object.keys(READS).slice(0, Object.keys(READS).indexOf("rus"));
// A name with English letters among those of another alphabet: "Проект Falcon".
const isMixed = (name) => !isLatin(name) && /[a-z]/i.test(name);

// The one of `languages` to read `name` in: null when English will do, and
// undefined when none of them knows all of its letters.
function languageFor(name, languages = Object.keys(READS)) {
  const letters = lettersOf(name).filter((c) => !/[a-z]/.test(c));
  return letters.length ? languages.find((language) => letters.every(READS[language])) : null;
}

// The parts of a name to look for one by one: its words, where no one language
// reads them all, and otherwise the whole of it.
function piecesOf(name) {
  if (languageFor(name) !== undefined && !isMixed(name)) return [name];
  return name.split(/\s+/).filter((word) => /[\p{L}\p{N}]/u.test(word));
}

// Scripts with no spaces between words, or that text recognition breaks up
// anyway: it reads 张伟 as "张 伟", and 腾讯QQ as "腾讯 QQ".
const UNSPACED = String.raw`[\p{scx=Han}\p{scx=Hira}\p{scx=Kana}\p{sc=Hangul}\p{sc=Thai}\p{sc=Lao}\p{sc=Khmer}\p{sc=Myanmar}]`;
const GAPS = new RegExp(String.raw`(?<=${UNSPACED})[^\S\n]+|[^\S\n]+(?=${UNSPACED})`, "gu");
const isUnspaced = (text) => new RegExp(UNSPACED, "u").test(text);

// A character of these is a syllable or a word, so two can be a whole name.
const isSyllabic = (text) => /[\p{sc=Han}\p{sc=Hira}\p{sc=Kana}\p{sc=Hangul}]/u.test(text);

// Letters an accent doesn't come off of, as they are often read.
const PLAIN = { ł: "l", ø: "o", đ: "d", ð: "d", ı: "i", þ: "p", ß: "ss", æ: "ae", œ: "oe" };

// Text as a name is looked for in it: lowercase, with no accents (so "ё" is
// "е") nor marks of its direction, every apostrophe one, since text recognition
// reads the ʼ and ’ of "зʼявиться" as ' (and "Ľuboš" as "L'uboš"), and no spaces
// of its making.
const fold = (text) =>
  text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\p{M}\p{Cf}]/gu, "")
    .replace(/[łøđðıþßæœ]/g, (c) => PLAIN[c])
    .replace(/[ʼʻ‘’`´]/g, "'")
    .replace(/(?<=[dlt])'/g, "")
    .replace(GAPS, "");

// Letters drawn alike, as one of them. A word of only the Cyrillic ones here is
// read as Latin, "Тарас Кос" as "Tapac Koc", and one of Latin ones beside
// Cyrillic as that, "Acme" as "Асте", where т can be a t or an m. A capital I is
// read as an l: "loana".
const TWINS = { а: "a", в: "b", е: "e", к: "k", м: "m", н: "h", о: "o", р: "p", с: "c", у: "y", х: "x", і: "i", ј: "j", ѕ: "s" };
const twins = (text, te) => text.replace(/[авекмнорстухіјѕ]/g, (c) => ({ ...TWINS, т: te })[c]).replace(/(?<![\p{L}\p{N}])[i1|](?=\p{L})/gu, "l");
// Shorter names would be found in everyday words: "Сом" in ".com".
const TWINS_FROM = 4;

const asWord = (text) => new RegExp(`(?<![\\p{L}\\p{N}])${text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}])`, "u");

// Whether `name` is in `folded`, the text of a screen as fold() makes it. A
// `whole` name counts only as words of its own, where its script has words.
function shows(folded, name, { whole = false } = {}) {
  const pieces = piecesOf(name);
  if (pieces.length > 1) return pieces.every((piece) => shows(folded, piece, { whole }));
  const term = fold(name);
  if (whole && !isUnspaced(term) ? asWord(term).test(folded) : folded.includes(term)) return true;
  return lettersOf(term).length >= TWINS_FROM && ["t", "m"].some((te) => asWord(twins(term, te)).test(twins(folded, te)));
}

module.exports = { LATIN, languageFor, isMixed, piecesOf, isSyllabic, fold, shows };
