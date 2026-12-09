const test = require("node:test");
const assert = require("node:assert");
const { guessLanguage, languageOf, isLanguage, wordsFor } = require("../skills/explaincast/scripts/lib/language");

test("a Cyrillic narration reads as Russian, or as Ukrainian when it writes і, ї, є or ґ", () => {
  assert.strictEqual(guessLanguage("Нажмите кнопку Loop, и через 55 секунд появится отчёт."), "ru");
  assert.strictEqual(guessLanguage("Натисніть кнопку Loop, і за 55 секунд з’явиться звіт."), "uk");
  assert.strictEqual(guessLanguage("Откройте настройки шаблона"), "ru");
  assert.strictEqual(guessLanguage("Відкрийте налаштування"), "uk");
});

test("a narration in Latin letters has no language guessed, so it stays as before", () => {
  assert.strictEqual(guessLanguage("Click Start, and both services come up."), null);
  assert.strictEqual(guessLanguage("Öffnen Sie die Einstellungen."), null);
  assert.strictEqual(guessLanguage(""), null);
  // A few Russian words in an English line are still English.
  assert.strictEqual(guessLanguage("Open the Колесо tab, then click Save and wait."), null);
});

test("video.json language wins over the narration's letters, and only a two-letter code counts", () => {
  const narration = [{ id: "a", text: "Нажмите кнопку." }, { id: "b", ms: 1200 }];
  assert.strictEqual(languageOf({ narration }), "ru");
  assert.strictEqual(languageOf({ narration, language: "uk" }), "uk");
  assert.strictEqual(languageOf({ narration, language: "Russian" }), "ru");
  assert.strictEqual(languageOf({ narration: [{ id: "a", text: "Click it." }] }), null);
  assert.strictEqual(languageOf({ narration: [{ id: "a", text: "Click it." }], language: "en" }), "en");
  assert.ok(isLanguage("uk") && !isLanguage("ukr") && !isLanguage("RU") && !isLanguage(7));
});

test("youtube.txt's headings are in the video's language, English for any other", () => {
  assert.deepStrictEqual(wordsFor("ru"), { intro: "Вступление", learn: "Вы узнаете:", chapters: "Главы:", tags: "Теги:" });
  assert.strictEqual(wordsFor("uk").learn, "Ви дізнаєтеся:");
  assert.strictEqual(wordsFor(null).learn, "You'll learn:");
  assert.strictEqual(wordsFor("de").chapters, "Chapters:");
});
