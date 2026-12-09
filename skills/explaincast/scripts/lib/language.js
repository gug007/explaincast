// The language a video is narrated in: video.json "language", a two-letter
// code ("en", "ru", "uk"), or else the one its narration's letters show,
// Russian or Ukrainian, as those are the only ones they tell apart. Null means
// unknown, which everything treats as English, as before there was a language.
const CYRILLIC = /\p{Script=Cyrillic}/gu;
const LATIN = /\p{Script=Latin}/gu;
const count = (text, re) => (text.match(re) || []).length;

// Ukrainian writes і, ї, є and ґ, which Russian has none of, and Russian ы, э,
// ъ and ё, which Ukrainian has none of.
function guessLanguage(text = "") {
  const cyrillic = count(text, CYRILLIC);
  if (!cyrillic || cyrillic < count(text, LATIN)) return null;
  return count(text, /[іїєґ]/giu) > count(text, /[ыэъё]/giu) ? "uk" : "ru";
}

const isLanguage = (code) => typeof code === "string" && /^[a-z]{2}$/.test(code);

// A "language" that is no code is lint.js's to report; a voice run, which
// lint doesn't check first, guesses instead of sending it on.
const languageOf = (video = {}) => (isLanguage(video.language) ? video.language : guessLanguage((video.narration || []).map((l) => l.text || "").join(" ")));

// How long a word takes to say, for a line not voiced yet: Russian words ran
// 483 ms each in a real video, a third more than English's 370.
const WORD_MS = { ru: 480, uk: 480 };
const wordMs = (language) => WORD_MS[language] ?? 370;

// The words a video writes for its viewer in its own language: the first
// chapter's name when no line names one, and youtube.txt's headings.
const WORDS = {
  en: { intro: "Intro", learn: "You'll learn:", chapters: "Chapters:", tags: "Tags:" },
  ru: { intro: "Вступление", learn: "Вы узнаете:", chapters: "Главы:", tags: "Теги:" },
  uk: { intro: "Вступ", learn: "Ви дізнаєтеся:", chapters: "Розділи:", tags: "Теги:" },
};
const wordsFor = (language) => WORDS[language] || WORDS.en;

module.exports = { guessLanguage, languageOf, isLanguage, wordMs, wordsFor };
