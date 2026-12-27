// The language a video is narrated in: video.json "language", a two-letter
// code ("en", "ru", "uk"), or else the one its narration's letters show,
// Russian or Ukrainian, as those are the only ones they tell apart. Null means
// unknown: the transcriber guesses, and the rest treats it as English.
const CYRILLIC = /\p{Script=Cyrillic}/gu;
const LATIN = /\p{Script=Latin}/gu;
const count = (text, re) => (text.match(re) || []).length;

// The alphabet a narration has to keep to, and the letters it has to show one
// of. Bulgarian, Serbian, Macedonian and others write Cyrillic too, and a wrong
// language is worse for the transcriber than none, so anything else is unknown.
const GUESSED = [
  { code: "ru", alphabet: /^[а-яё]+$/iu, own: /[ыэё]/iu },
  { code: "uk", alphabet: /^[а-щьюяґєії]+$/iu, own: /[ґєії]/iu },
];
function guessLanguage(text) {
  const cyrillic = text.match(CYRILLIC) || [];
  if (!cyrillic.length || cyrillic.length < count(text, LATIN)) return null;
  const letters = cyrillic.join("");
  return GUESSED.find((g) => g.alphabet.test(letters) && g.own.test(letters))?.code ?? null;
}

const nameOf = (type, code) => new Intl.DisplayNames("en", { type, fallback: "none" }).of(code);
const isLanguage = (code) => typeof code === "string" && /^[a-z]{2}$/.test(code) && !!nameOf("language", code);

// The code meant by one in capitals, or by a country's: "uk" for "UA".
function meantBy(code) {
  if (!/^[a-z]{2}$/i.test(code)) return null;
  if (isLanguage(code.toLowerCase())) return code.toLowerCase();
  const region = code.toUpperCase();
  return nameOf("region", region) ? new Intl.Locale("und", { region }).maximize().language : null;
}

// What is wrong with a video's "language", or null.
function languageProblem(code) {
  if (code == null || isLanguage(code)) return null;
  const meant = meantBy(code);
  return `video.json "language" is a two-letter code, such as "en", "ru" or "uk" (got ${JSON.stringify(code)}${meant ? `; ${nameOf("language", meant)} is "${meant}"` : ""})`;
}

// A "language" that is no code is languageProblem's to report, and is never
// sent on.
function languageOf(video) {
  if (isLanguage(video.language)) return video.language;
  return guessLanguage((video.narration || []).map((l) => l.text).join(" "));
}

// `wordMs` is how long a word takes to say, for a line not voiced yet: Russian
// words ran 483 ms each in a real video, a third more than English's. `words`
// are what a video writes for its viewer: the first chapter's name when no
// line names one, and youtube.txt's headings. Any other language uses English's.
const LANGUAGES = {
  en: { wordMs: 370, words: { intro: "Intro", learn: "You'll learn:", chapters: "Chapters:", tags: "Tags:" } },
  ru: { wordMs: 480, words: { intro: "Вступление", learn: "Вы узнаете:", chapters: "Главы:", tags: "Теги:" } },
  uk: { wordMs: 480, words: { intro: "Вступ", learn: "Ви дізнаєтеся:", chapters: "Розділи:", tags: "Теги:" } },
};
const known = (language) => LANGUAGES[language] || LANGUAGES.en;
const wordMs = (language) => known(language).wordMs;
const wordsFor = (language) => known(language).words;

// The three letters an MP4 and Tesseract name a language by.
const THREE_LETTERS = Object.fromEntries(
  "en eng ru rus uk ukr es spa de deu fr fra it ita pt por nl nld pl pol tr tur cs ces sk slk sl slv hr hrv sr srp bg bul ro ron hu hun el ell sv swe da dan nb nob no nor fi fin et est lv lav lt lit be bel ka kat hy hye kk kaz he heb ar ara fa fas hi hin id ind vi vie th tha ja jpn ko kor zh zho"
    .match(/\S+ \S+/g).map((pair) => pair.split(" ")),
);
const threeLetters = (code) => THREE_LETTERS[code] ?? null;

module.exports = { threeLetters, guessLanguage, languageOf, languageProblem, isLanguage, wordMs, wordsFor };
