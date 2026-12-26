const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Under this an action still reads as landing on its word.
const CUE_LATE_MS = 300;
// A check's wait (Timing `fast`) lasts this long at most where the target
// can't tell when it is still, and a step's own pause this long.
const QUIET_MS = 250;
const PAUSE_MS = 40;

const ONES = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
const TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];

function spell(n) {
  if (n < 20) return [ONES[n]];
  if (n < 100) return n % 10 ? [TENS[Math.floor(n / 10)], ONES[n % 10]] : [TENS[n / 10]];
  if (n < 1000) return [ONES[Math.floor(n / 100)], "hundred", ...(n % 100 ? spell(n % 100) : [])];
  return [...spell(Math.floor(n / 1000)), "thousand", ...(n % 1000 ? spell(n % 1000) : [])];
}

// "eight" → "eighth": the last word of a spelled number, as an ordinal.
const ORDINAL_OF = { one: "first", two: "second", three: "third", five: "fifth", eight: "eighth", nine: "ninth", twelve: "twelfth" };
const ordinalOf = (w) => ORDINAL_OF[w] || (w.endsWith("y") ? `${w.slice(0, -1)}ieth` : `${w}th`);

// What Russian and Ukrainian write after a number's hyphen for how its word
// ends. Anything else there is a word of its own ("MP4-файл", "9-мая").
const ENDINGS = [
  "й я е ю х м го му ми ти ть ью тью мя ый ой ий ая ое ые ья ье ого ому его ему ых их ым им ыми ими ую ом ем ух ех ёх ём тый",
  "а у і ї ій ої ою ша ше ші шу шої шій шою ших шим га ге гі гу гої гій гою та тя те тє ті ту тю тий тої тій тою тих тим ма ме мі мої мій мою мих мим ох ьох тьох ьом",
];
const NUMBER_ENDING = new RegExp(`(\\d)[-‐‑–](?:${ENDINGS.join(" ").normalize("NFD").replace(/ /g, "|")})(?![\\p{L}\\p{M}\\p{N}])`, "gu");

// Words as the transcript and the script both reduce to them: lowercase, no
// punctuation or accents, and numbers spelled out, so "96%" in one and
// "ninety-six percent" in the other are the same three words, and "всё" and
// "все" (or "café" and "cafe") are the same word. Every dot between digits
// splits them, so a version reads as its parts ("3.2.7": three two seven), and
// "5th" reads "fifth". A Russian or Ukrainian ending after a hyphen ("5-й",
// "90-х", "1-ше") goes, leaving the number. Every apostrophe goes, the ʼ
// Ukrainian writes too (a letter to Unicode), so "зʼявиться" is "з'явиться".
// A word spelled from digits keeps them (`digits`), and the words of one
// written number share an `id` (prefixed by `group`).
// Each word of the text reduces on its own, so the words of a text are those
// of its words in turn (captions.js counts on that).
const tokens = (t, group = "") =>
  t
    .toLowerCase()
    .replace(/[ʼʻ]/g, "")
    .replace(/%/g, " percent")
    .replace(/(\d)\.(?=\d)/g, "$1 ")
    .normalize("NFD")
    .replace(NUMBER_ENDING, "$1")
    .replace(/[^\p{L}\p{N}\s-]/gu, "")
    .replace(/-/g, " ")
    .split(/\s+/)
    .filter(Boolean)
    .flatMap((w, i) => {
      const id = `${group}${i}`;
      if (/^\d{1,6}$/.test(w)) return spell(Number(w)).map((x) => ({ w: x, digits: w, id }));
      const ordinal = /^(\d{1,6})(?:st|nd|rd|th)$/.exec(w);
      if (ordinal) return spell(Number(ordinal[1])).map((x, k, all) => ({ w: k === all.length - 1 ? ordinalOf(x) : x, digits: ordinal[1], id }));
      if (/^\d+$/.test(w)) return [{ w, digits: w, id }];
      return [{ w }];
    });

const norm = (t) => tokens(t).map((x) => x.w);

// How the transcript spells what the voice says right (video.json "heard"): a
// heard word for a written one ({ "sas": "sass" }), or either side a phrase
// ({ "karucapatogac": "karutsa patoghits dot" }). Both sides reduce as words do.
// Every "pronounce" entry is one too, both ways round, since the transcript
// writes "lpm" said as "l p m" either way; and a "heard" entry for how a word
// is said ({ "lpn": "l p m" }) also stands for the word as written ("lpm").
function heardTable(heard, pronounce) {
  const as = new Map();
  const phrases = [];
  const add = (h, w) => {
    if (!h.length || !w.length || h.join(" ") === w.join(" ")) return;
    if (h.length === 1 && w.length === 1) as.set(h[0], (as.get(h[0]) || new Set()).add(w[0]));
    else phrases.push({ h, w });
  };
  const writtenFor = new Map();
  for (const [word, say] of Object.entries(pronounce || {})) {
    const [w, s] = [norm(word), norm(String(say))];
    add(s, w);
    add(w, s);
    if (w.length) writtenFor.set(s.join(" "), w);
  }
  for (const [k, v] of Object.entries(heard || {})) {
    const [h, w] = [norm(k), norm(String(v))];
    add(h, w);
    if (writtenFor.has(w.join(" "))) add(h, writtenFor.get(w.join(" ")));
  }
  return { as, phrases };
}

let HEARD = heardTable();
function setHeard(heard, pronounce) {
  HEARD = heardTable(heard, pronounce);
}

// A "heard" phrase spoken at `k` that stands for the written words at `i`.
const heardPhrase = (spoken, k, all, i, table) =>
  table.phrases.find(({ h, w }) => h.every((x, n) => spoken[k + n]?.n === x) && w.every((x, n) => all[i + n] === x));
// Words that match each other: those that sound alike, and "percent", which
// "%" reads as (tokens), with what a Russian or Ukrainian line says for it.
const ALIKE = [
  ["to", "too", "two"],
  ["for", "four"],
  "percent процент процента процентов проценты процентам процентами процентах відсоток відсотка відсотки відсотків відсоткам відсотками відсотках".split(" "),
];
const heardAs = (heard, word, table) => !!table.as.get(heard)?.has(word);
const same = (heard, word, table) =>
  heard === word ||
  heardAs(heard, word, table) ||
  ALIKE.some((set) => set.includes(heard) && set.includes(word)) ||
  (heard.endsWith("s") && word.endsWith("s") && heard.length > 3 && heardAs(heard.slice(0, -1), word.slice(0, -1), table));

// What a number word is worth, cardinal or ordinal ("eighth" is an 8).
const NUMBER_WORDS = new Map();
const numberType = (v) => (v === 0 ? "zero" : v < 10 ? "unit" : v < 20 ? "teen" : v < 100 ? "tens" : v < 1000 ? "hundreds" : "scale");
for (const [i, w] of ONES.entries()) NUMBER_WORDS.set(w, { type: numberType(i), v: i });
for (const [i, w] of TENS.entries()) if (w) NUMBER_WORDS.set(w, { type: numberType(i * 10), v: i * 10 });
NUMBER_WORDS.set("hundred", { type: "hundred", v: 100 });
NUMBER_WORDS.set("thousand", { type: "scale", v: 1000 });
NUMBER_WORDS.set("million", { type: "scale", v: 1e6 });
for (const [w, k] of [...NUMBER_WORDS]) if (k.type !== "zero") NUMBER_WORDS.set(ordinalOf(w), { ...k, ord: true });

// Russian and Ukrainian number words in their cases, as tokens() reduces them
// ("трёх" to "трех", "п'ять" to "пять"). A hundred has a word of its own
// ("двести"), a whole "hundreds" rather than English's "two hundred".
const CYRILLIC_CARDINALS = [
  [0, "ноль нуль нуля нулю нолём нулём ноле нуле нулі"],
  [1, "один одна одно одни одного одной одному одним одну одном одною одних одними одне одної одній"],
  [2, "два две двух двум двумя дві двох двом двома"],
  [3, "три трёх трём тремя трьох трьом трьома"],
  [4, "четыре четырёх четырём четырьмя чотири чотирьох чотирьом чотирма"],
  [5, "пять пяти пятью п'ять п'яти п'ятьох п'ятьом п'ятьма"],
  [6, "шесть шести шестью шість шістьох шістьом шістьма"],
  [7, "семь семи семью сім сімох сімом сімома сьома"],
  [8, "восемь восьми восемью восьмью вісім вісьмох вісьмом вісьма вісьмома"],
  [9, "девять девяти девятью дев'ять дев'яти дев'ятьох дев'ятьом дев'ятьма"],
  [10, "десять десяти десятью десятьох десятьом десятьма"],
  [40, "сорок сорока"],
  [50, "пятьдесят пятидесяти пятьюдесятью п'ятдесят п'ятдесяти п'ятдесятьох п'ятдесятьма"],
  [60, "шестьдесят шестидесяти шестьюдесятью шістдесят шістдесяти шістдесятьох шістдесятьма"],
  [70, "семьдесят семидесяти семьюдесятью сімдесят сімдесяти сімдесятьох сімдесятьма"],
  [80, "восемьдесят восьмидесяти восемьюдесятью восьмьюдесятью вісімдесят вісімдесяти вісімдесятьох вісімдесятьма"],
  [90, "девяносто девяноста дев'яносто дев'яноста"],
  [100, "сто ста"],
  [200, "двести двухсот двумстам двумястами двухстах двісті двохсот двомстам двомастами двохстах"],
  [300, "триста трёхсот трёмстам тремястами трёхстах трьохсот трьомстам трьомастами трьохстах"],
  [400, "четыреста четырёхсот четырёмстам четырьмястами четырёхстах чотириста чотирьохсот чотирьомстам чотирмастами чотирьохстах"],
  [500, "пятьсот пятисот пятистам пятьюстами пятистах п'ятсот п'ятистам п'ятьмастами"],
  [600, "шестьсот шестисот шестистам шестьюстами шестистах шістсот шістьмастами"],
  [700, "семьсот семисот семистам семьюстами семистах сімсот сімомастами"],
  [800, "восемьсот восьмисот восьмистам восемьюстами восьмьюстами восьмистах вісімсот вісьмомастами"],
  [900, "девятьсот девятисот девятистам девятьюстами девятистах дев'ятсот дев'ятисот дев'ятистам дев'ятьмастами дев'ятистах"],
  [1000, "тысяча тысячи тысяч тысяче тысячу тысячей тысячью тысячам тысячами тысячах тисяча тисячі тисяч тисячу тисячею тисячам тисячами тисячах"],
  [1e6, "миллион миллиона миллионов миллиону миллионом миллионе миллионы миллионам миллионами миллионах мільйон мільйона мільйонів мільйону мільйоном мільйоні мільйони мільйонам мільйонами мільйонах"],
];
// The rest are stems and their endings: [first number, step, stems, endings],
// the stems counting up from the first number. 11 to 19, 20 and 30 decline
// alike. Ordinals are adjectives, "третий" and "третій" soft ones. Ukrainian
// "друг-" keeps only the forms Russian doesn't write for "other" or "friend"
// ("других", "другу").
const RU_TY = "ь и ью";
const UK_TY = "ь и ьох ьом ьма";
const RU_ORD = "ый ой ая ое ые ого ому ым ом ую ых ыми";
const UK_ORD = "ий а е ого ому им ій у ою і их ими ім";
const RU_TEENS = "одиннадцат двенадцат тринадцат четырнадцат пятнадцат шестнадцат семнадцат восемнадцат девятнадцат";
const UK_TEENS = "одинадцят дванадцят тринадцят чотирнадцят п'ятнадцят шістнадцят сімнадцят вісімнадцят дев'ятнадцят";
const CARDINAL_STEMS = [
  [11, 1, RU_TEENS, RU_TY],
  [11, 1, UK_TEENS, UK_TY],
  [20, 10, "двадцат тридцат", RU_TY],
  [20, 10, "двадцят тридцят", UK_TY],
];
const ORDINAL_STEMS = [
  [1, 1, "перв втор", RU_ORD],
  [1, 1, "перш", UK_ORD],
  [2, 1, "друг", "ий е ій ою і"],
  [3, 1, "трет", "ий ья ье ьи ьего ьему ьим ьем ью ьей ьих ьими"],
  [3, 1, "трет", "ій я є ього ьому ім ю ьою і іх іми"],
  [4, 1, "четверт пят шест седьм восьм девят десят", RU_ORD],
  [4, 1, "четверт п'ят шост сьом восьм дев'ят десят", UK_ORD],
  [11, 1, RU_TEENS, RU_ORD],
  [11, 1, UK_TEENS, UK_ORD],
  [20, 10, "двадцат тридцат сороков пятидесят шестидесят семидесят восьмидесят девяност", RU_ORD],
  [20, 10, "двадцят тридцят сороков п'ятдесят шістдесят сімдесят вісімдесят дев'яност", UK_ORD],
  [100, 100, "сот двухсот трехсот четырехсот пятисот шестисот семисот восьмисот девятисот", RU_ORD],
  [100, 100, "сот двохсот трьохсот чотирьохсот п'ятисот шестисот семисот восьмисот дев'ятисот", UK_ORD],
  [1000, 1, "тысячн", "ый ая ое ого ом"],
  [1000, 1, "тисячн", "ий а е ого ому"],
];
function addCyrillic(v, forms, ord) {
  for (const [w] of forms.map(norm)) if (!NUMBER_WORDS.has(w)) NUMBER_WORDS.set(w, { type: numberType(v), v, ...(ord && { ord }) });
}
function addStems(rows, ord) {
  for (const [from, step, stems, endings] of rows)
    for (const [i, stem] of stems.split(" ").entries()) addCyrillic(from + i * step, endings.split(" ").map((e) => stem + e), ord);
}
// Cardinals go first, since a word keeps its first reading: "сьома" is a 7
// before it is a 7th.
for (const [v, forms] of CYRILLIC_CARDINALS) addCyrillic(v, forms.split(" "));
addStems(CARDINAL_STEMS);
addStems(ORDINAL_STEMS, true);

// Whether a number word carries on the number so far: "twenty" then "six",
// "fifteen" then "hundred", but not "three" then "two" (a version's parts) or
// "twenty" then "twenty" (a year said in pairs). A whole hundred ("двести")
// follows only a thousand or a million, and only one of those follows digits
// ("10 thousand").
function joins(cur, k) {
  if (cur.last === "a") return k?.type === "hundred" || k?.type === "scale";
  if (cur.last === "digits") return k?.type === "scale" && !k.ord && cur.group > 0 && cur.group < 1000;
  if (!k || cur.last === "ord" || cur.last === "zero" || k.type === "zero") return false;
  if (k.type === "unit") return ["tens", "hundred", "hundreds", "scale"].includes(cur.last);
  if (k.type === "teen" || k.type === "tens") return ["hundred", "hundreds", "scale"].includes(cur.last);
  if (k.type === "hundred") return cur.group > 0 && cur.group < 100;
  if (k.type === "hundreds") return cur.last === "scale";
  return cur.group > 0;
}

// The numbers in a run of words (tokens()), by the index they start at:
// { end, value, digits }. A number written in digits is one number, or with
// a scale word after it the two are ("10 thousand", "10 тысяч"); one in
// words is read as people say it ("fifteen hundred", "two thousand twenty
// six", "a hundred and five").
function numbersIn(toks) {
  const found = new Map();
  let cur = null;
  const close = (end) => {
    if (cur) found.set(cur.start, { start: cur.start, end, value: cur.total + cur.group, digits: cur.last === "digits" ? cur.digits : null });
    cur = null;
  };
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if (cur?.id != null && t.id === cur.id) continue;
    if (t.digits) {
      close(i);
      cur = { start: i, id: t.id, total: 0, group: Number(t.digits), digits: t.digits, last: "digits" };
      continue;
    }
    const next = toks[i + 1];
    if (t.w === "a" && next && !next.digits && ["hundred", "scale"].includes(NUMBER_WORDS.get(next.w)?.type) && !NUMBER_WORDS.get(next.w).ord) {
      close(i);
      cur = { start: i, total: 0, group: 0, last: "a" };
      continue;
    }
    if (t.w === "and" && cur && (cur.last === "hundred" || cur.last === "scale") && next && !next.digits && joins(cur, NUMBER_WORDS.get(next.w))) continue;
    const k = NUMBER_WORDS.get(t.w);
    if (!k) {
      close(i);
      continue;
    }
    if (!cur || !joins(cur, k)) {
      close(i);
      cur = { start: i, total: 0, group: 0, last: null };
    }
    if (k.type === "hundred") cur.group = (cur.group || 1) * 100;
    else if (k.type === "scale") [cur.total, cur.group] = [cur.total + (cur.group || 1) * k.v, 0];
    else cur.group += k.v;
    cur.last = k.ord ? "ord" : k.type;
    if (cur.last === "ord" || cur.last === "zero") close(i + 1);
  }
  close(toks.length);
  return found;
}

// Where a number starting at `k` and worth `value` ends, its thousands
// written apart ("1,500" heard as "1" "500", or the "1 500" Russian and
// Ukrainian write), or null.
function groupsEnd(nums, k, value) {
  let { digits, end } = nums.get(k);
  for (let next = nums.get(end); digits && next?.digits?.length === 3; next = nums.get(end)) {
    digits += next.digits;
    end = next.end;
    if (Number(digits) === value) return end;
  }
  return null;
}

// Where the written number at `i` and the spoken one at `k` end, [written,
// spoken], or null if they differ: the same number however it is written
// ("1500", "fifteen hundred"), a cardinal for an ordinal ("Eighth," heard as
// "8"), or thousands that either side splits (groupsEnd).
function numberEnds(written, i, said, k) {
  const [w, s] = [written.get(i), said.get(k)];
  if (!w || !s) return null;
  if (w.value === s.value) return [w.end, s.end];
  const saidEnd = groupsEnd(said, k, w.value);
  if (saidEnd) return [w.end, saidEnd];
  const writtenEnd = groupsEnd(written, i, s.value);
  return writtenEnd && [writtenEnd, s.end];
}

// The words of a transcript, each with its onset and the transcript's words it
// came from (`src` to `last`). Whisper keeps the "%" of a number such as "75%"
// as an empty word after it; that word is the "percent". It also splits a
// Ukrainian number at its apostrophe ("п'ятий" heard as "п" "ятий"), which is
// one word again here.
const SPLIT_NUMBER = ["п", "дев"];
function spokenWords(words = []) {
  const spoken = [];
  let afterNumber = false;
  for (const [i, w] of words.entries()) {
    const parts = tokens(w.word || "", `${i}:`);
    if (!parts.length && afterNumber && !(w.word || "").trim()) parts.push({ w: "percent" });
    for (const p of parts) {
      const prev = spoken.at(-1);
      const joined = SPLIT_NUMBER.includes(prev?.n) && prev.n + p.w;
      if (joined && NUMBER_WORDS.has(joined)) Object.assign(prev, { w: joined, n: joined, last: i });
      else spoken.push({ ...p, n: p.w, ms: w.start * 1000, src: i, last: i });
    }
    afterNumber = parts.length > 0 && parts.at(-1).digits != null;
  }
  return spoken;
}

// Start time (ms) of each word of `text` in the clip, or null where the
// transcript has no match for it. A number is matched whole, by its value, so
// the way the transcript writes it doesn't matter; every word of it gets a
// time from the spoken number, in step where the two have as many words.
// `heardAt` holds the spoken words [from, to) each matched word took. `table`
// is the "heard" entries to match by (heardTable), setHeard's by default.
function alignWords(text, words, table = HEARD) {
  const script = tokens(text);
  const all = script.map((t) => t.w);
  const spoken = spokenWords(words || []);
  const written = numbersIn(script);
  const said = numbersIn(spoken);
  const times = new Array(all.length).fill(null);
  const heardAt = new Array(all.length).fill(null);
  const match = (from, to, k, end, msOf = () => spoken[k].ms) => {
    for (let x = from; x < to; x++) [times[x], heardAt[x]] = [msOf(x), [k, end]];
  };
  let j = 0;
  for (let i = 0; i < all.length; i++) {
    for (let k = j; k < Math.min(spoken.length, j + 4); k++) {
      const ends = numberEnds(written, i, said, k);
      if (ends) {
        const [to, end] = ends;
        match(i, to, k, end, (x) => spoken[Math.min(k + (x - i), end - 1)].ms);
        j = end;
        i = to - 1;
        break;
      }
      const phrase = heardPhrase(spoken, k, all, i, table);
      if (phrase) {
        match(i, i + phrase.w.length, k, k + phrase.h.length);
        j = k + phrase.h.length;
        i += phrase.w.length - 1;
        break;
      }
      if (same(spoken[k].n, all[i], table)) {
        match(i, i + 1, k, k + 1);
        j = k + 1;
        break;
      }
      if (i + 1 < all.length && spoken[k].n === all[i] + all[i + 1]) {
        match(i, i + 2, k, k + 1);
        i += 1;
        j = k + 1;
        break;
      }
      if (k + 1 < spoken.length && spoken[k].n + spoken[k + 1].n === all[i]) {
        match(i, i + 1, k, k + 2);
        j = k + 2;
        break;
      }
    }
  }
  return { all, times, spoken, heardAt };
}

// Up to a few words either side of words [a, b] of `list`, the run itself in
// brackets: "…apartment on [Karutsa-patoghits dot] am…". An empty run (a > b)
// shows as "[ ]" before word a.
const CONTEXT = 3;
function inContext(list, a, b) {
  const lo = Math.max(0, a - CONTEXT);
  const hi = Math.min(list.length, b + 1 + CONTEXT);
  const run = a > b ? " " : list.slice(a, b + 1).join(" ");
  return [lo > 0 ? "…" : "", [...list.slice(lo, a), `[${run}]`, ...list.slice(b + 1, hi)].join(" "), hi < list.length ? "…" : ""].join("");
}

// The written words the transcript has no match for, in runs, each set
// against what was heard between its matched neighbours: words [i, end] of
// the text, spoken words [from, to). Nothing heard there means the voice
// skipped the run ("skipped"). A short run heard as a few other words is most
// likely a name the transcript spells its own way ("spelling"); anything
// longer may be the voice saying something else ("differs"). A currency's
// name with nothing heard for it, right after a number heard in digits, is
// the transcript writing the sum with its sign, "$34" for "34 dollars"
// ("currency"). `aligned` is alignWords()'s result.
const CURRENCY_WORD = /^(dollars?|euros?|pounds?|cents?|долл?ар\p{L}*|евро|євро|рубл\p{L}*|гривн\p{L}*|гривен\p{L}*|фунт\p{L}*|цент\p{L}*|копе\p{L}*)$/u;
function gapRuns({ all, times, spoken, heardAt }) {
  const runs = [];
  for (let i = 0; i < all.length; i++) {
    if (times[i] != null) continue;
    let end = i;
    while (end + 1 < all.length && times[end + 1] == null) end++;
    const from = i > 0 ? heardAt[i - 1][1] : 0;
    const to = end + 1 < all.length ? heardAt[end + 1][0] : spoken.length;
    const heard = Math.max(0, to - from);
    const sum = !heard && from > 0 && spoken[from - 1].digits != null && all.slice(i, end + 1).every((w) => CURRENCY_WORD.test(w));
    const kind = sum ? "currency" : !heard ? "skipped" : heard <= 3 && end - i + 1 <= 4 ? "spelling" : "differs";
    runs.push({ i, end, from, to, kind });
    i = end;
  }
  return runs;
}

// gapRuns() as the report shows them, but for a currency's name, which was
// said: the run in its written context, what
// was heard there, and for a spelling the video.json "heard" entry that
// matches it. `table` is the "heard" entries to match by, setHeard's by
// default.
function transcriptGaps(text, words = [], table = HEARD) {
  const aligned = alignWords(text, words, table);
  const written = text.split(/\s+/).filter(Boolean);
  const wordOf = written.flatMap((w, n) => norm(w).map(() => n));
  const said = words.map((w) => (w.word || "").trim());
  return gapRuns(aligned).filter((r) => r.kind !== "currency").map(({ i, end, from, to, kind }) => {
    const heard = aligned.spoken.slice(from, to).map((s) => s.n);
    const at = from < aligned.spoken.length ? aligned.spoken[from].src : said.length;
    const [ha, hb] = heard.length ? [aligned.spoken[from].src, aligned.spoken[to - 1].last] : [at, at - 1];
    return {
      kind,
      wrote: inContext(written, wordOf[i], wordOf[end]),
      heard: inContext(said, ha, hb),
      ...(kind === "spelling" && { entry: { [heard.join(" ")]: aligned.all.slice(i, end + 1).join(" ") } }),
    };
  });
}

// An onset for every word of `text`; a word the transcript missed is placed
// between its nearest timed neighbours (or the clip's edges).
function onsets(text, words, lineMs) {
  const { all, times } = alignWords(text, words);
  return times.map((t, i) => {
    if (t != null) return t;
    let lo = i - 1;
    while (lo >= 0 && times[lo] == null) lo--;
    let hi = i + 1;
    while (hi < all.length && times[hi] == null) hi++;
    const loMs = lo >= 0 ? times[lo] : 0;
    const hiMs = hi < all.length ? times[hi] : lineMs;
    return loMs + ((i - lo) / (hi - lo)) * (hiMs - loMs);
  });
}

// Where the words of `want` first occur, in order, inside `all`; -1 if not.
// `fits` says whether a word of `all` does for one of `want`.
function findPhrase(all, want, from = 0, fits = (w, x) => w === x) {
  for (let i = from; i + want.length <= all.length; i++) {
    if (want.every((x, k) => fits(all[i + k], x))) return i;
  }
  return -1;
}

// The terms video.json "hide" lists.
const hideTerms = (hide) => (Array.isArray(hide) ? hide.filter((t) => typeof t === "string" && t.trim()) : []);

// How a Russian or Ukrainian word changes in its cases, by how it ends: the
// part of it that stays, then the endings that part takes. Only these endings
// count, so "Настя" is in "Настю" and not in "настройки". The words are norm()'s,
// where й is и, ё is е and ї is і. A word that changes in another way ("Лев",
// "Льва") is not found.
const endings = (list) => `(?:${norm(list).join("|")})`;
const HARD = "а у ом ем е ы и і о ой ей ою ею ої ам ами ах ові еві";
const SOFT = "я ю ем єм е є и і ї ей ій ею єю ью ям ями ях еві єві";
const ADJECTIVE = "ый ий ой ій ого его ому ему ым им ом ем а я ая яя у ю ую юю е є ое ее и і ї ые ие ої ою ею ых их ыми ими";
const CASES = [
  [/^(.+(?:[оеє]в|[иіы]н))а?$/u, "$1", endings(`${HARD} ым им ых их ыми ими`)], // Иванов and Иванова: Ивановым, Ивановых
  [/^(.{3,})(?:[ыиоі]и|ая|яя|ое|ее)$/u, "$1", endings(ADJECTIVE)], // Достоевский: Достоевского
  [/^(.{2,})[аоуыіэ]$/u, "$1", endings(HARD)], // Лена: Лену
  [/^(.{2,})[яьиеєю]$/u, "$1", endings(SOFT)], // Мария, Игорь, Сергей: Марию, Игоря, Сергея
  [/^(.+[^аоуыіэяьиеєю])$/u, "$1", endings(`${HARD} ${SOFT}`)], // Иван, Ігор: Ивану, Ігоря
  [/^(.+[^аоуыіэяьиеєю])$/u, "$1(?:[оеє]в)?сь?к", endings(ADJECTIVE)], // Сбербанк: сбербанковский
  [/^(.{2,})[ео]([^аоуыіэяьиеєю])ь?$/u, "$1$2", endings(`${HARD} ${SOFT}`)], // Павел: Павла
  [/^(.+)і([^аоуыіэяьиеєю])$/u, "$1[оеє]$2", endings(HARD)], // Федір, Київ: Федора, Києва
  [/^(.+)га$/u, "$1зі", ""], // Ольга: Ользі
  [/^(.+)ка$/u, "$1ці", ""], // Наталка: Наталці
];
const CYRILLIC_WORD = /^\p{Script=Cyrillic}+$/u;

// The forms of a term's word: its cases, or an English word's "s" ("Acme's").
function formsOf(word) {
  const other = CYRILLIC_WORD.test(word)
    ? CASES.filter(([ends]) => ends.test(word)).map(([ends, stays, takes]) => word.replace(ends, stays) + takes)
    : [`${word}e?s`];
  return new RegExp(`^(?:${[word, ...other].join("|")})$`, "u");
}

// `text` with the words that an address, a name in code or two alphabets run
// together set apart: "bob@acme.com", "AcmeCloud", "acme_2" and "Acmeом".
const apart = (text) =>
  text
    .replace(/['’‘ʼʻ`´]/g, "")
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, " ")
    .replace(/\p{Ll}(?=\p{Lu})|\p{Lu}(?=\p{Lu}\p{Ll})|\p{L}(?=\p{N})|\p{Script=Latin}(?=\p{Script=Cyrillic})/gu, "$& ");

// Whether `text` names `term` (video.json "hide"), however either is written:
// the term's words in a row, each in any of its forms, whether they stand
// apart ("Acme Cloud") or run together ("AcmeCloud", "acmecloud.com").
function mentions(text, term) {
  const words = norm(term);
  if (!words.length) return false;
  const wanted = [words, norm(apart(term)), [words.join("")]].map((want) => want.map(formsOf));
  return [norm(text), norm(apart(text))].some((all) => wanted.some((want) => findPhrase(all, want, 0, (w, form) => form.test(w)) >= 0));
}

// The narration clock a stage keeps: which line is playing, when it started,
// and where in it a cue phrase is spoken.
// The narration clock. In a check (`fast`, make.js --check) a wait lasts only
// until the target is still, a step's pause or glide only a moment, and the
// clock jumps the rest, so every word and step stays where the take has it.
// Waiting on the target right after a jump is time the take would have spent
// in that wait, so it comes back off the jump (`credit`), until a press or a
// key starts something new (`spend`). A quick take (`quick`, quality.js) is
// recorded on the same clock with every glide and pause at its real length, so
// only the time in which nothing moves is jumped.
class Timing {
  constructor(opts = {}) {
    this.log = opts.log || (() => {});
    this.quick = !!opts.quick;
    this.fast = !!opts.fast || this.quick;
    this.skew = 0;
    this.bank = 0;
    this.waitFrom = null;
    this.limit = null;
  }

  // While it waits on the target the clock stands still for as long as
  // `credit` will take back, so what is recorded meanwhile has its right time.
  now() {
    const at = Date.now();
    const waited = this.waitFrom == null ? 0 : Math.min(at - this.waitFrom, this.bank);
    const now = at + this.skew - waited;
    return this.limit == null ? now : Math.min(now, this.limit);
  }

  // Runs `step`, which is `ms` long. In a quick take it counts as no more than
  // that, however long a busy Mac took over it: there is no wait afterwards in
  // which the take would catch up.
  async lasting(ms, step) {
    if (!this.quick) return step();
    const outer = this.limit;
    const end = this.now() + ms;
    this.limit = end;
    try {
      return await step();
    } finally {
      this.limit = null;
      this.skew -= Math.max(0, this.now() - end);
      this.limit = outer;
    }
  }

  beginLine(line) {
    this.line = line;
    this.lineStart = this.now();
  }

  // ms after the line starts at which `text` is spoken. Text words are aligned
  // to the clip's transcript; a word the transcript missed is interpolated
  // between its nearest timed neighbours (or the clip's edges).
  cueMs(text) {
    const { all, times } = alignWords(this.line.text, this.line.words);
    const at = findPhrase(all, norm(text));
    if (at < 0) throw new Error(`cue "${text}" is not in line "${this.line.id}"`);
    if (times[at] == null && this.line.words?.length) this.log(`cue "${text}" interpolated (transcript missed it)`);
    return Math.round(onsets(this.line.text, this.line.words, this.line.ms)[at]);
  }

  // Waits until an action `leadMs` long has to start to finish on the cue. When
  // that moment has passed the action lands late, which only shows in the
  // finished video, so it is reported.
  async holdForCue(text, leadMs) {
    const at = this.cueMs(text) - leadMs;
    const late = this.now() - (this.lineStart + at);
    if (late > CUE_LATE_MS) {
      const note = `"${text}" lands ${(late / 1000).toFixed(1)} s late: the steps before it ran past the word, so start them sooner or add words before it`;
      if (this.line.words?.length) this.warn("cue", note);
      else this.log(`${note} (estimated timing)`);
    }
    await this.holdUntil(at);
  }

  // Waits for a word, for what a beat does by itself (an idea page's next step).
  at(text) {
    return this.holdForCue(text, 0);
  }

  async hold(ms) {
    if (!this.fast) return sleep(ms);
    if (!(ms > 0)) return;
    const start = Date.now();
    await this.lasting(ms, () => this.quiet(ms));
    this.jump(ms - (Date.now() - start));
  }

  // A step's own pause, such as the beat between a glide and its press.
  async pause(ms) {
    if (!this.fast || this.quick) return this.lasting(ms, () => sleep(ms));
    const real = Math.min(ms, PAUSE_MS);
    await sleep(real);
    this.jump(ms - real);
  }

  jump(ms) {
    if (!this.fast || !(ms > 0)) return;
    this.skew += ms;
    this.bank += ms;
  }

  async holdUntil(msFromLineStart) {
    const rest = this.lineStart + msFromLineStart - this.now();
    if (rest > 0) await this.hold(rest);
  }

  // A check's wait of up to `ms`, until the target is still; a target that
  // can tell does better.
  async quiet(ms) {
    await sleep(Math.min(ms, QUIET_MS));
  }

  // `ms` spent waiting on the target, which a check takes off its last jumps.
  // `waiting` starts such a wait and `credit` ends it.
  waiting(from = Date.now()) {
    if (this.fast) this.waitFrom = from;
  }

  credit(ms) {
    this.waitFrom = null;
    const back = Math.min(ms, this.bank);
    this.skew -= back;
    this.bank -= back;
  }

  spend() {
    this.bank = 0;
  }

  // How long a topic card stays up: through the line's narration by default,
  // or until the cue word in `until` is spoken, so the rest of the line plays
  // over the app.
  cardMs(opts = {}) {
    if (opts.ms) return opts.ms;
    const end = opts.until ? this.lineStart + this.cueMs(opts.until) : this.lineStart + this.line.ms + 400;
    return Math.max(opts.until ? 1200 : 2800, end - this.now());
  }

  // A zoom keyframe for the compositor: the picture eases to `scale` around
  // (cx, cy) in output pixels over `ms`, finishing on the cue word when one is
  // given, and stays there until the next keyframe. Its id (`<line>#<n>`) and
  // the target's rectangle let video.json "zooms" adjust it at mux time.
  async recordZoom(scale, cx, cy, opts = {}, target = {}) {
    const ms = opts.ms ?? 700;
    if (opts.cue) await this.holdForCue(opts.cue, ms);
    this.zooms = this.zooms || [];
    const lineId = this.line?.id || "lead";
    const n = this.zooms.filter((z) => z.id?.startsWith(`${lineId}#`)).length + 1;
    const rect = target.rect && Object.fromEntries(Object.entries(target.rect).map(([k, v]) => [k, Math.round(v)]));
    const zoom = {
      id: `${lineId}#${n}`,
      startMs: this.now() - this.t0,
      ms,
      scale: Math.min(3, Math.max(1, scale)),
      cx: Math.round(cx),
      cy: Math.round(cy),
      ...(target.sel && { sel: target.sel, at: target.at || [0.5, 0.5], rect }),
    };
    this.zooms.push(zoom);
    this.log(`zoom ${scale === 1 ? "out" : `${scale}x at ${Math.round(cx)},${Math.round(cy)}`} over ${ms}ms`);
    return zoom;
  }
}

module.exports = { sleep, norm, alignWords, gapRuns, transcriptGaps, onsets, findPhrase, hideTerms, mentions, setHeard, heardTable, Timing };
