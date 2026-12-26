const test = require("node:test");
const assert = require("node:assert");
const { buildCues, holdCues, toSrt, toVtt, transcript, wrap } = require("../skills/explaincast/scripts/lib/captions");
const { chapters, chapterMarks } = require("../skills/explaincast/scripts/lib/chapters");

const words = (text, step = 280) => text.split(" ").map((word, i) => ({ word, start: (i * step) / 1000, end: (i * step + 240) / 1000 }));

const lines = [
  { id: "title", text: "Multiple Claude Code accounts in acme.", words: words("Multiple cloud code accounts in ACME."), ms: 2400 },
  {
    id: "limit",
    text: "Down in the sidebar, your main Claude login has already used almost all of its weekly limit, so add a second one.",
    words: words("Down in the sidebar, your main cloud login has already used almost all of its weekly limit, so add a second one."),
    ms: 6400,
  },
  { id: "outro", silent: true, ms: 3200 },
];
const timeline = {
  totalMs: 16000,
  lines: [
    { id: "title", startMs: 500, ms: 2400 },
    { id: "limit", startMs: 3400, ms: 6400 },
    { id: "outro", startMs: 12800, ms: 3200 },
  ],
};

test("captions carry the script's words, not what speech recognition heard", () => {
  const cues = buildCues(timeline, lines);
  const text = cues.map((c) => c.text).join(" ");
  assert.match(text, /Claude Code/);
  assert.match(text, /acme\./);
  assert.doesNotMatch(text, /cloud|LPM/);
});

test("cues are ordered, never overlap, and fit two 42-character lines", () => {
  const cues = buildCues(timeline, lines);
  cues.forEach((c, i) => {
    assert.ok(c.endMs > c.startMs);
    if (i) assert.ok(c.startMs >= cues[i - 1].endMs);
    for (const l of c.text.split("\n")) assert.ok(l.length <= 42, l);
    assert.ok(c.text.split("\n").length <= 2);
  });
  assert.strictEqual(cues[0].startMs, 500);
  assert.ok(cues.at(-1).endMs <= 12800);
});

test("a caption stays until the next one starts, but not into a line with no words or past six seconds", () => {
  const said = (id, startMs, text) => [{ id, startMs, ms: 2000 }, { id, text, words: words(text), ms: 2000 }];
  const all = [
    said("a", 500, "Open the settings page first."),
    said("b", 3500, "Then press Save."),
    [{ id: "card", startMs: 6000, ms: 2000 }, { id: "card", silent: true, ms: 2000 }],
    said("c", 8000, "Wait for the list."),
    said("d", 30000, "It is there."),
  ];
  const t = { totalMs: 33000, lines: all.map(([l]) => l) };
  const spoken = all.map(([, l]) => l);
  const before = buildCues(t, spoken);
  const held = holdCues(before, t, spoken);
  assert.deepStrictEqual(before.map((c) => c.endMs), [2160, 4600, 9380, 31100]);
  assert.deepStrictEqual(held.map((c) => c.endMs), [3500, 6000, 14000, 33000]);
  assert.deepStrictEqual(held.map((c) => [c.startMs, c.text]), before.map((c) => [c.startMs, c.text]));
});

test("SRT numbering and clock format", () => {
  const srt = toSrt([{ startMs: 500, endMs: 3661001, text: "a\nb" }]);
  assert.strictEqual(srt, "1\n00:00:00,500 --> 01:01:01,001\na\nb\n");
  assert.strictEqual(wrap("short"), "short");
});

test("chapters start at 0:00, come from cards and lines, and flag YouTube's limits", () => {
  const t = {
    totalMs: 90000,
    cards: [
      { title: "Video", startMs: 500, ms: 3000, first: true },
      { title: "Second part", startMs: 30000, ms: 2000 },
      { title: "example.com", startMs: 86000, ms: 3200, hold: true },
    ],
    lines: [
      { id: "a", startMs: 500, ms: 3000 },
      { id: "b", startMs: 30000, ms: 3000 },
      { id: "c", startMs: 60000, ms: 3000 },
      { id: "d", startMs: 84000, ms: 2000 },
      { id: "outro", startMs: 86000, ms: 3200 },
    ],
  };
  const video = { narration: [{ id: "a", text: "x" }, { id: "b", text: "x" }, { id: "c", text: "x", chapter: "Third part" }, { id: "d", text: "x", chapter: "Too short" }, { id: "outro" }] };
  const { list, problems } = chapters(t, video);
  assert.deepStrictEqual(list.map((c) => [c.ms, c.name]), [[0, "Intro"], [30000, "Second part"], [60000, "Third part"], [84000, "Too short"]]);
  assert.strictEqual(problems.length, 1);
  assert.match(problems[0], /"Too short" lasts 2\.0 s/);
});

test("captions never break inside a name or a label, and a short tail joins the cue before", () => {
  assert.strictEqual(wrap("But on cellular, or on another Wi-Fi, the app can't reach it."), "But on cellular, or on another Wi-Fi,\nthe app can't reach it.");
  assert.doesNotMatch(wrap("Now the iPhone. Open the app and tap Set up Built-in Tailscale."), /(the|Set|Built-in)\n/);
  const text = "Your Mac shows up under On this Wi-Fi, so tap it.";
  const cues = buildCues({ totalMs: 6000, lines: [{ id: "pick", startMs: 0, ms: 4000 }] }, [{ id: "pick", text, words: words(text), ms: 4000 }]);
  assert.strictEqual(cues.length, 1);
});

test("a chapter starts on the second nearer its line, never on the tail of the line before", () => {
  const t = {
    totalMs: 120000,
    cards: [],
    lines: [
      { id: "a", startMs: 500, ms: 3000 },
      { id: "b", startMs: 60000, ms: 14200 },
      { id: "c", startMs: 74998, ms: 3000 },
      { id: "d", startMs: 100300, ms: 3000 },
    ],
  };
  const video = { narration: [{ id: "a", text: "x" }, { id: "b", text: "x", chapter: "B" }, { id: "c", text: "x", chapter: "C" }, { id: "d", text: "x", chapter: "D" }] };
  assert.deepStrictEqual(chapters(t, video).list.map((c) => c.ms), [0, 60000, 75000, 100000]);
});

test("the same cues as WebVTT, with a dot before the milliseconds", () => {
  const vtt = toVtt([{ startMs: 500, endMs: 3661001, text: "a\nb" }, { startMs: 3661001, endMs: 3662000, text: "c" }]);
  assert.strictEqual(vtt, "WEBVTT\n\n00:00:00.500 --> 01:01:01.001\na\nb\n\n01:01:01.001 --> 01:01:02.000\nc\n");
});

test("the transcript is the script, a paragraph a line, under its chapters", () => {
  const t = {
    totalMs: 90000,
    cards: [{ title: "Video", startMs: 500, ms: 3000, first: true }, { title: "Second part", startMs: 30050, ms: 2000 }],
    lines: [
      { id: "a", startMs: 500, ms: 3000 },
      { id: "b", startMs: 30000, ms: 3000 },
      { id: "c", startMs: 60000, ms: 3000 },
      { id: "outro", startMs: 86000, ms: 3200 },
    ],
  };
  const video = { title: "Video", narration: [{ id: "a", text: "First, *this*." }, { id: "b", text: "Then that." }, { id: "c", text: "Last one.", chapter: "Third part" }, { id: "outro", ms: 3200 }] };
  assert.strictEqual(transcript(t, video), "Video\n\nIntro (0:00)\n\nFirst, this.\n\nSecond part (0:30)\n\nThen that.\n\nThird part (1:00)\n\nLast one.\n");
  const plain = transcript({ ...t, cards: [] }, { ...video, narration: video.narration.map(({ chapter, ...n }) => n) });
  assert.strictEqual(plain, "Video\n\nFirst, this.\n\nThen that.\n\nLast one.\n");
});

test("a Russian or Ukrainian caption line never ends on a preposition or a conjunction", () => {
  assert.strictEqual(wrap("Откройте настройки шаблона и включите галочку на панели"), "Откройте настройки шаблона\nи включите галочку на панели");
  assert.strictEqual(wrap("Відкрийте налаштування шаблону і ввімкніть прапорець на панелі"), "Відкрийте налаштування шаблону\nі ввімкніть прапорець на панелі");
  assert.doesNotMatch(wrap("Нажмите на кнопку в правом углу и подождите пару секунд"), /\s(в|и|на)\n/);
  assert.doesNotMatch(wrap("Затем откройте вкладку Отчёт Продаж и выберите нужный период"), /Отчёт\nПродаж/);
});

test("the first chapter is named in the video's language when no line names it", () => {
  const t = { lines: [{ id: "a", startMs: 500, ms: 3000 }], cards: [] };
  const name = (video) => chapterMarks(t, video)[0].name;
  assert.strictEqual(name({ narration: [{ id: "a", text: "Нажмите эту кнопку." }] }), "Вступление");
  assert.strictEqual(name({ narration: [{ id: "a", text: "Натисніть кнопку." }] }), "Вступ");
  assert.strictEqual(name({ narration: [{ id: "a", text: "Click it." }] }), "Intro");
  assert.strictEqual(name({ narration: [{ id: "a", text: "Нажмите кнопку.", chapter: "Начало" }] }), "Начало");
});
