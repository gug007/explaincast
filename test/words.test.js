const test = require("node:test");
const assert = require("node:assert");
const { norm, alignWords, transcriptGaps, onsets, findPhrase, mentions, setHeard, heardTable, Timing } = require("../skills/explaincast/scripts/lib/words");

const heard = (text, step = 300) => text.split(" ").map((word, i) => ({ word, start: (i * step) / 1000, end: (i * step + 250) / 1000 }));

test("numbers and percent read the same written or heard", () => {
  assert.deepStrictEqual(norm("96%"), ["ninety", "six", "percent"]);
  assert.deepStrictEqual(norm("ninety-six percent"), ["ninety", "six", "percent"]);
  assert.deepStrictEqual(norm("Step 2, then 1.5x"), ["step", "two", "then", "one", "5x"]);
  assert.deepStrictEqual(norm("2026"), ["two", "thousand", "twenty", "six"]);
});

test("the transcript's digits and misheard names still align", () => {
  const { times } = alignWords("It's at ninety-six percent of the weekly limit", heard("It's at 96% of the weekly limit"));
  assert.ok(times.every((t) => t != null), `unaligned: ${times}`);
  setHeard({ cloud: "claude", clods: "claudes" });
  const names = alignWords("Open Claude, then Claude's menu", heard("Open cloud, then Clods menu"));
  setHeard();
  assert.ok(names.times.every((t) => t != null));
  const sounds = alignWords("Two or three, too", heard("to or three two"));
  assert.ok(sounds.times.every((t) => t != null));
});

const untimed = (text, words) => {
  const { all, times } = alignWords(text, words);
  return all.filter((_, i) => times[i] == null);
};

test("a version reads as its parts, however many dots it has", () => {
  assert.deepStrictEqual(norm("0.7.57"), ["zero", "seven", "fifty", "seven"]);
  assert.deepStrictEqual(untimed("A scan of version 0.7.57 lists them.", heard("A scan of version 0 7 57 lists them")), []);
  assert.deepStrictEqual(untimed("PDF.js stays on 5.7.284, on purpose.", heard("PDF js stays on 5 7 284 on purpose")), []);
  // The speak-time check re-speaks a clip whose last two words go untimed.
  const { times } = alignWords("A fresh build now carries DOMPurify 3.2.7.", heard("A fresh build now carries DOMPurify 3 2 7"));
  assert.ok(times.slice(-2).every((t) => t != null), "a line ending on a version keeps its ending");
});

test("a number matches by its value, however the transcript writes it", () => {
  assert.deepStrictEqual(untimed("All 3,066 library tests pass.", heard("All 3 066 library tests pass")), []);
  assert.deepStrictEqual(untimed("Its first 1,500 characters show.", heard("Its first 1 500 characters show")), []);
  assert.deepStrictEqual(untimed("Its first fifteen hundred characters show.", heard("Its first 1 500 characters show")), []);
  assert.deepStrictEqual(untimed("That leaves two hundred and ninety free spots.", heard("That leaves 290 free spots")), []);
  assert.deepStrictEqual(untimed("Now it holds a hundred and fifty projects.", heard("Now it holds 150 projects")), []);
  assert.deepStrictEqual(untimed("Wait one second.", heard("Wait 1 second")), []);
  // The nearest match wins, number or not: "two" is the "to" right there, not the "two" further on.
  assert.deepStrictEqual(alignWords("Two or three, too", heard("to or three two")).times, [0, 300, 600, 900]);
});

test("ordinals match their digits, and the cardinal the transcript may give", () => {
  assert.deepStrictEqual(norm("5th"), ["fifth"]);
  assert.deepStrictEqual(norm("21st"), ["twenty", "first"]);
  assert.deepStrictEqual(untimed("Eighth, the check error from Monday.", heard("8 The check error from Monday")), []);
  assert.deepStrictEqual(untimed("Built on November 5th.", heard("Built on November fifth")), []);
  assert.deepStrictEqual(untimed("The twenty-first run.", heard("The 21st run")), []);
});

test("a percent Whisper keeps as an empty word still counts as said", () => {
  const words = [
    { word: "anything", start: 2.38, end: 2.66 },
    { word: "at", start: 2.66, end: 2.94 },
    { word: "75", start: 2.94, end: 3.36 },
    { word: "", start: 3.36, end: 3.74 },
    { word: "or", start: 3.9, end: 4.1 },
    { word: "more", start: 4.1, end: 4.4 },
  ];
  const { times } = alignWords("anything at seventy-five percent or more", words);
  assert.deepStrictEqual(times, [2380, 2660, 2940, 2940, 3360, 3900, 4100]);
  assert.deepStrictEqual(untimed("anything at 75 or more", [...words.slice(0, 3), { word: "", start: 3.36 }, ...words.slice(4)]), []);
});

test("a number's words are timed in step with the spoken ones, and a cue on it lands there", () => {
  const { times } = alignWords("first fifteen hundred characters", heard("first 1 500 characters"));
  assert.deepStrictEqual(times, [0, 300, 600, 900]);
  const t = new Timing();
  t.beginLine({ id: "a", text: "Only its first 1,500 characters show", words: heard("Only its first 1 500 characters show"), ms: 3000 });
  assert.strictEqual(t.cueMs("1,500"), 900);
  assert.strictEqual(t.cueMs("characters"), 1500);
});

test("each word reduces on its own, so captions can count a word's parts", () => {
  const text = "Eighth: v0.7.57 is 96% done, 1,500 rows on the 21st, twenty-first try.";
  const parts = text.split(/\s+/).reduce((n, w) => n + norm(w).length, 0);
  assert.strictEqual(parts, norm(text).length);
});

test("a heard entry can stand for a phrase, on either side", () => {
  setHeard({ karucapatogac: "Karutsa-patoghits dot", "super base": "Supabase" });
  const site = alignWords("Find an apartment on Karutsa-patoghits dot am today.", heard("Find an apartment on KarucaPatogac am today."));
  const db = alignWords("It keeps rows in Supabase now.", heard("It keeps rows in super base now."));
  setHeard();
  assert.deepStrictEqual(site.times, [0, 300, 600, 900, 1200, 1200, 1200, 1500, 1800]);
  assert.deepStrictEqual(db.times, [0, 300, 600, 900, 1200, 1800]);
});

test("a gap in the transcript is a skip or a spelling, shown against what was heard", () => {
  const [spelling] = transcriptGaps("Find an apartment on Karutsa-patoghits dot am today.", heard("Find an apartment on KarucaPatogac am today."));
  assert.deepStrictEqual(spelling, {
    kind: "spelling",
    wrote: "…an apartment on [Karutsa-patoghits dot] am today.",
    heard: "…an apartment on [KarucaPatogac] am today.",
    entry: { karucapatogac: "karutsa patoghits dot" },
  });
  setHeard(spelling.entry);
  assert.deepStrictEqual(transcriptGaps("Find an apartment on Karutsa-patoghits dot am today.", heard("Find an apartment on KarucaPatogac am today.")), []);
  setHeard();
  const [skipped] = transcriptGaps("Save it now. Then close it.", heard("Save it now."));
  assert.deepStrictEqual(skipped, { kind: "skipped", wrote: "Save it now. [Then close it.]", heard: "Save it now. [ ]" });
  const [differs] = transcriptGaps("Open the menu and pick a theme you like.", heard("Open the settings pane, scroll down, then like."));
  assert.strictEqual(differs.kind, "differs");
  assert.strictEqual(differs.entry, undefined);
  assert.deepStrictEqual(transcriptGaps("All 3,066 tests pass on 0.7.57.", heard("All 3 066 tests pass on 0 7 57.")), []);
});

test("a word the transcript missed gets an onset between its neighbours", () => {
  const at = onsets("click the blue button", [{ word: "click", start: 0, end: 0.2 }, { word: "button", start: 0.9, end: 1.1 }], 1500);
  assert.strictEqual(at[0], 0);
  assert.ok(at[1] > 0 && at[1] < at[2] && at[2] < 900);
  assert.strictEqual(at[3], 900);
});

test("phrases are found in order, and again after a first match", () => {
  const all = norm("Remove it, then press Remove it again");
  const first = findPhrase(all, norm("Remove it"));
  assert.strictEqual(first, 0);
  assert.strictEqual(findPhrase(all, norm("Remove it"), first + 1), 4);
  assert.strictEqual(findPhrase(all, norm("not here")), -1);
});

test("cueMs lands on the spoken word and refuses a cue the line lacks", () => {
  const t = new Timing();
  t.beginLine({ id: "a", text: "Now click Send it", words: heard("Now click Send it"), ms: 2000 });
  assert.strictEqual(t.cueMs("Send"), 600);
  assert.throws(() => t.cueMs("Stop"), /not in line "a"/);
});

test("an action that can't reach its word in time is reported, once the timing is real", async () => {
  const warnings = [];
  const stage = new Timing();
  stage.warn = (kind, message) => warnings.push(message);
  stage.lineStart = Date.now() - 2000;
  stage.line = { id: "a", text: "Press save now", ms: 3000, words: [{ word: "Press", start: 0.1, end: 0.4 }, { word: "save", start: 1, end: 1.3 }, { word: "now", start: 1.4, end: 1.6 }] };
  await stage.holdForCue("save", 500);
  assert.match(warnings[0], /"save" lands 1\.\d s late/);
  stage.line = { ...stage.line, words: [] };
  await stage.holdForCue("save", 500);
  assert.strictEqual(warnings.length, 1, "a dry run's estimate only logs");
});

const timed = ({ times }) => times.every((t) => t != null);

test("a pronounce entry matches its word however the transcript writes it, as said or as written", () => {
  const table = heardTable({}, { lpm: "l p m", Auth0: "auth zero" });
  assert.ok(timed(alignWords("Open l p m, then auth zero.", heard("Open LPM, then Auth0."), table)), "the line as said, heard as written");
  assert.ok(timed(alignWords("Open lpm, then Auth0.", heard("Open l p m, then auth zero."), table)), "the line as written, heard as said");
  assert.ok(!timed(alignWords("Open lpm, then Auth0.", heard("Open l p m, then auth zero."), heardTable())), "without the entries");
  setHeard({}, { lpm: "l p m" });
  const cue = alignWords("Open lpm now", heard("Open l p m now"));
  setHeard();
  assert.ok(timed(cue), "setHeard's table is the default");
});

test("a heard entry written for how a word is said stands for the word as written too", () => {
  const table = heardTable({ lpn: "l p m" }, { lpm: "l p m" });
  assert.ok(timed(alignWords("Open l p m now", heard("Open lpn now"), table)));
  assert.ok(timed(alignWords("Open lpm now", heard("Open lpn now"), table)));
  const both = heardTable({ daniel: "daniil" }, { Daniil: "Daniel" });
  assert.deepStrictEqual([...both.as.get("daniel")], ["daniil"], "one word heard for one written, once");
});

test("a hide term is found in its other forms, and not inside other words", () => {
  assert.ok(mentions("Позвоните Иванову завтра.", "Иванов"));
  assert.ok(mentions("Колеса крутятся.", "Колесо"));
  assert.ok(mentions("Спросите Марию.", "Мария"));
  assert.ok(mentions("Зʼявиться у Колесі.", "колесо"));
  assert.ok(mentions("Open Acme's plan, then two Acmes.", "Acme"));
  assert.ok(mentions("Open ACME Cloud now.", "acme cloud"));
  assert.ok(!mentions("Run the problem fix.", "Rob"));
  assert.ok(!mentions("About starting a project.", "Start"));
  assert.ok(!mentions("Ленты нет.", "Лена"), "a short Cyrillic name is matched whole");
  assert.ok(!mentions("Open it.", ""));
});

test("a hide term is found in an address, in a name in code and where words run together", () => {
  for (const text of ["Open acme.com now.", "Write to bob@acme.com.", "See https://app.acme.io/users", "Open the AcmeCloud page.", "Open acme_staging or ACME2.", "Это в Acmeе и у Acme’а."]) assert.ok(mentions(text, "Acme"), text);
  for (const text of ["Go to acmecloud.com.", "Open AcmeCloud.", "Open Acme's Cloud."]) assert.ok(mentions(text, "Acme Cloud"), text);
  assert.ok(mentions("Open Acme Cloud.", "AcmeCloud"));
  assert.ok(mentions("Open acmecloud.", "AcmeCloud"));
  assert.ok(mentions("Open acme.com now.", "acme.com"));
});

test("every word of a Russian or Ukrainian hide term is found in its cases", () => {
  const cases = {
    "Иван Петров": ["Позвоните Ивану Петрову завтра.", "Поговорите с Иваном Петровым."],
    "Мария Иванова": ["Спросите Марию Иванову.", "Отчёт Марии Ивановой."],
    "Дмитрий Достоевский": ["Письмо Дмитрию Достоевскому."],
    "Андрій Шевченко": ["Лист Андрієві Шевченку."],
    Сергей: ["Письмо Сергею от Сергея."],
    Лена: ["Позвоните Лене."],
    Павел: ["Позвоните Павлу."],
    Ольга: ["Подзвоніть Ользі."],
    Федір: ["Лист Федора."],
    Сбербанк: ["Зайдите в сбербанковский кабинет."],
  };
  for (const [term, texts] of Object.entries(cases)) for (const text of texts) assert.ok(mentions(text, term), `${term}: ${text}`);
});

test("a word that only starts like a Russian hide term is not one", () => {
  const others = { Настя: "Откройте настройки, это настоящий отчёт.", Вера: "Верно, мы верим.", Кот: "Кто это, который час?", Виктория: "Откройте викторину.", Олег: "Спросите Ольгу.", Максим: "Максимальный тариф." };
  for (const [term, text] of Object.entries(others)) assert.ok(!mentions(text, term), `${term}: ${text}`);
});

test("a Russian or Ukrainian number matches by its value, in digits or in words, in any case", () => {
  assert.deepStrictEqual(untimed("Через 55 секунд появится отчёт.", heard("Через пятьдесят пять секунд появится отчёт")), []);
  assert.deepStrictEqual(untimed("Через пятьдесят пять секунд появится отчёт.", heard("Через 55 секунд появится отчёт")), []);
  assert.deepStrictEqual(untimed("Не больше пятидесяти пяти минут.", heard("Не больше 55 минут")), []);
  assert.deepStrictEqual(untimed("За 55 секунд з'явиться звіт.", heard("За п'ятдесят п'ять секунд з'явиться звіт")), []);
  assert.deepStrictEqual(untimed("Осталось двести пятьдесят мест.", heard("Осталось 250 мест")), []);
  assert.deepStrictEqual(untimed("Это тысяча двести строк.", heard("Это 1200 строк")), []);
  assert.deepStrictEqual(untimed("Сто тысяч просмотров.", heard("100000 просмотров")), []);
});

test("a Russian or Ukrainian year or ordinal matches its digits", () => {
  assert.deepStrictEqual(untimed("Это было в 2026 году, 3 клика.", heard("Это было в две тысячи двадцать шестом году три клика")), []);
  assert.deepStrictEqual(untimed("Це було у 2026 році, три кліки.", heard("Це було у дві тисячі двадцять шостому році 3 кліки")), []);
  assert.deepStrictEqual(untimed("На 5-м шаге всё готово.", heard("На пятом шаге всё готово")), []);
  assert.deepStrictEqual(untimed("Другий крок простий.", heard("2-й крок простий")), []);
  assert.deepStrictEqual(untimed("Третья вкладка справа.", heard("3-я вкладка справа")), []);
  assert.deepStrictEqual(untimed("Это двадцать первый запуск.", heard("Это 21-й запуск")), []);
});

test("only a number's ending goes after its hyphen, not a word of its own", () => {
  assert.deepStrictEqual(norm("MP4-файл"), ["mp4", ...norm("файл")]);
  assert.deepStrictEqual(norm("GPT-4-чат"), ["gpt", "four", "чат"]);
  assert.deepStrictEqual(norm("9-мая"), ["nine", "мая"]);
  assert.strictEqual(findPhrase(norm("Скачайте MP4-файл сейчас."), norm("файл")), 2);
  for (const t of ["5-й", "5-го", "5-ти", "5-ый", "5-та", "5-тої", "5-тий", "5-ём", "5–й", "5-й".normalize("NFD")]) assert.deepStrictEqual(norm(t), ["five"], t);
  assert.deepStrictEqual(norm("90-х"), ["ninety"]);
  assert.deepStrictEqual(norm("2-га"), ["two"]);
});

test("Russian and Ukrainian percent words and split thousands still count as said", () => {
  assert.deepStrictEqual(untimed("Готово на 50%.", heard("Готово на 50 процентов")), []);
  assert.deepStrictEqual(untimed("Готово на 50%.", heard("Готово на 50 відсотків")), []);
  assert.deepStrictEqual(untimed("Первые 1 500 знаков видны.", heard("Первые 1500 знаков видны")), []);
  assert.deepStrictEqual(untimed("Уже 10 000 установок.", heard("Уже 10000 установок")), []);
  // Separate numbers stay separate: a countdown is three numbers, not three hundred twenty-one.
  assert.deepStrictEqual(untimed("Три, два, один, старт.", heard("3 2 1 старт")), []);
  assert.deepStrictEqual(norm("5-й"), ["five"]);
});

test("every Ukrainian apostrophe reads alike: ʼ, ’ and '", () => {
  assert.deepStrictEqual(norm("зʼявиться"), norm("з'явиться"));
  assert.deepStrictEqual(norm("з’явиться"), norm("з'явиться"));
  assert.deepStrictEqual(untimed("Кнопка зʼявиться за пʼять секунд.", heard("Кнопка з'явиться за 5 секунд")), []);
});

test("a number word the transcript splits at its apostrophe still reads as the number", () => {
  // Whisper gives "п'ятий" as two words, "п" and "ятий" (seen live).
  assert.deepStrictEqual(untimed("З першого по 5-й день тижня.", heard("З першого по п ятий день тижня")), []);
  assert.deepStrictEqual(untimed("Ще 90 днів.", heard("Ще дев яносто днів")), []);
  assert.deepStrictEqual(untimed("Потім 5 днів, з першого.", heard("Потім п ять днів з першого")), []);
});

test("each word of a number split at its apostrophes is timed where it is said", () => {
  const { all, times } = alignWords("П'ятсот п'ятдесят днів.", heard("П ятсот п ятдесят днів"));
  assert.deepStrictEqual(all, ["пятсот", "пятдесят", "днів"]);
  assert.deepStrictEqual(times, [0, 600, 1200]);
  const [gap] = transcriptGaps("Крок шостий готовий.", heard("Крок п ятий готовий"));
  assert.strictEqual(gap.heard, "Крок [п ятий] готовий", "a report shows both halves");
});

test("two words that only spell a number together are not one", () => {
  assert.deepStrictEqual(untimed("Видно о дно річки.", heard("Видно 1 річки")), ["о", "дно"]);
  assert.deepStrictEqual(untimed("Є друг і брат.", heard("Є 2 брат")), ["друг", "і"]);
});

test("digits with a scale word after them are one number", () => {
  assert.deepStrictEqual(untimed("Якщо сума більша за 10 000 гривень.", heard("Якщо сума більша за 10 тисяч гривень")), []);
  assert.deepStrictEqual(untimed("Больше 10 тысяч рублей.", heard("Больше 10000 рублей")), []);
  assert.deepStrictEqual(untimed("About 10 thousand users.", heard("About 10,000 users")), []);
  assert.deepStrictEqual(untimed("We had 3,000 users.", heard("We had 3 thousand users")), []);
});

test("a currency the transcript writes as a sign is no gap in the report, but a skipped word still is", () => {
  const said = (text) => text.split(" ").map((word, i) => ({ word, start: i * 0.3, end: i * 0.3 + 0.25 }));
  assert.deepStrictEqual(transcriptGaps("Цена 34 доллара в месяц.", said("Цена $34 в месяц.")), []);
  assert.deepStrictEqual(transcriptGaps("It costs 100 dollars.", said("It costs $100.")), []);
  assert.deepStrictEqual(transcriptGaps("It costs 100 dollars now.", said("It costs 100 now.")), [], "a sum heard in digits without its sign may lose the name too");
  assert.deepStrictEqual(transcriptGaps("Buy 3 red apples.", said("Buy 3 apples.")).map((g) => g.kind), ["skipped"]);
});
