const test = require("node:test");
const assert = require("node:assert");
const { guessLanguage, languageOf, languageProblem, isLanguage, wordsFor } = require("../skills/explaincast/scripts/lib/language");

test("a Cyrillic narration reads as Russian, or as Ukrainian when it writes і, ї, є or ґ", () => {
  assert.strictEqual(guessLanguage("Нажмите кнопку Loop, и через 55 секунд появится отчёт."), "ru");
  assert.strictEqual(guessLanguage("Натисніть кнопку Loop, і за 55 секунд з’явиться звіт."), "uk");
  assert.strictEqual(guessLanguage("ОТКРОЙТЕ ШАБЛОНЫ"), "ru");
  assert.strictEqual(guessLanguage("Відкрийте налаштування"), "uk");
});

test("another language in Cyrillic is left to the transcriber, and so is a line that could be one", () => {
  assert.strictEqual(guessLanguage("Натиснете бутона и след малко ще видите отчета. Той се отваря сам."), null, "Bulgarian");
  assert.strictEqual(guessLanguage("Първо отворете настройките, а после изберете шаблон."), null, "Bulgarian with ъ");
  assert.strictEqual(guessLanguage("Кликните на дугме и сачекајте да се извештај појави."), null, "Serbian");
  assert.strictEqual(guessLanguage("Кликнете на копчето и почекајте да се појави извештајот."), null, "Macedonian");
  assert.strictEqual(guessLanguage("Націсніце кнопку, і праз хвіліну з’явіцца справаздача, якую вы ўбачыце."), null, "Belarusian");
  assert.strictEqual(guessLanguage("Түймені басыңыз, сонда есеп ашылады."), null, "Kazakh");
  assert.strictEqual(guessLanguage("Откройте настройки шаблона"), null, "Russian, with no letter to show it");
});

test("a narration in Latin letters has no language guessed, so it stays as before", () => {
  assert.strictEqual(guessLanguage("Click Start, and both services come up."), null);
  assert.strictEqual(guessLanguage("Öffnen Sie die Einstellungen."), null);
  assert.strictEqual(guessLanguage(""), null);
  // A few Russian words in an English line are still English.
  assert.strictEqual(guessLanguage("Open the Колесо tab, then click Save and wait."), null);
});

test("video.json language wins over the narration's letters, and only a two-letter code counts", () => {
  const narration = [{ id: "a", text: "Нажмите эту кнопку." }, { id: "b", ms: 1200 }];
  assert.strictEqual(languageOf({ narration }), "ru");
  assert.strictEqual(languageOf({ narration, language: "uk" }), "uk");
  assert.strictEqual(languageOf({ narration, language: "Russian" }), "ru");
  assert.strictEqual(languageOf({ narration: [{ id: "a", text: "Click it." }] }), null);
  assert.strictEqual(languageOf({ narration: [{ id: "a", text: "Click it." }], language: "en" }), "en");
  assert.ok(isLanguage("uk") && !isLanguage("ukr") && !isLanguage("RU") && !isLanguage(7));
});

test("a code that is no language's is reported, with the one it was likely meant to be", () => {
  for (const code of [undefined, null, "en", "uk", "bg", "sr", "de", "ja"]) assert.strictEqual(languageProblem(code), null);
  assert.match(languageProblem("ua"), /got "ua"; Ukrainian is "uk"/);
  assert.match(languageProblem("UK"), /got "UK"; Ukrainian is "uk"/);
  assert.match(languageProblem("jp"), /got "jp"; Japanese is "ja"/);
  for (const code of ["xx", "Ukrainian", "en-US", "", 7]) assert.match(languageProblem(code), /\(got [^;]*\)$/);
  assert.strictEqual(languageOf({ narration: [{ id: "a", text: "Натисніть кнопку." }], language: "ua" }), "uk");
});

test("youtube.txt's headings are in the video's language, English for any other", () => {
  assert.deepStrictEqual(wordsFor("ru"), { intro: "Вступление", learn: "Вы узнаете:", chapters: "Главы:", tags: "Теги:" });
  assert.strictEqual(wordsFor("uk").learn, "Ви дізнаєтеся:");
  assert.strictEqual(wordsFor(null).learn, "You'll learn:");
  assert.strictEqual(wordsFor("de").chapters, "Chapters:");
});
