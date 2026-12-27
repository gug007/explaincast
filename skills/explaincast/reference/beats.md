# video.json and beats.js

## video.json

| Field | Meaning |
| --- | --- |
| `title` | The video's title |
| `for` | `public`, `client` or `me` |
| `target` | `{ type: "web", url \| file, device, cursor, colorScheme, clock, mock }` or `{ type: "window", app \| launch }`; both take `width`, `height` (default 1100×620 points, at most 1200×680). `device: "iphone"` (web) shows the page on a phone and sets its size (see On a phone). `file` is relative to the folder. `cursor: false` hides the drawn pointer. `launch` is `[command, ...args]`: a copy of its own, ended after the take, where `app` uses the running app's largest window. `clock` (web) is when the page's time starts, as in `"2026-03-14T10:00"` on this Mac's clock; it runs on from there, the same in every take. `mock` (web) answers requests instead of the server: `{ "**/api/user": "fixtures/user.json", "https://api.example.com/plan": { "name": "Team" } }`, a file from the folder or the JSON itself, and the first pattern that matches wins |
| `treatment` | An idea video's plan, written before its page: `{ subject, look, scenes: [{ id, shows }] }`. Every scene it names is a `<section class="scene" id>` in the page ([idea-pages.md](idea-pages.md)) |
| `narration` | `[{ id, text, chapter? }]`, one beat per id, in order. A line without `text` is a silent pause of `ms`. `chapter` names a chapter from that line on |
| `brand` | The closing card's words; the end is `{ "id": "outro", "ms": 3200 }` with `s.card(brand, { hold: true })` |
| `look` | A brand's look for the cards, the thumbnail and the canvas behind the window: `{ canvas, ink, font, logo, pools }`, every field optional. Without it, explaincast's own (warm canvas, serif, pools) for every audience, client videos included. `canvas` and `ink` are colours (`"#0e2a3c"`, `rgb()`, `hsl()`); `font` is a `.woff2`, `.woff`, `.ttf` or `.otf` file, or the name of a font installed on the Mac; `logo` is an `.svg`, `.png`, `.jpg` or `.webp` set above the words of a held card, the closing one; `pools` is `true`, `false` or one to three colours, and a brand's own `canvas` is flat unless it asks for them. Paths start at the video folder. `--mux-only` applies a change |
| `hide` | Terms that must not show: the checks flag them on screen (or warn that text recognition can't read a term's alphabet), lint warns when the title or the narration has one, and every cloud voice (OpenAI's or Google's, whichever needs an API key) stops before sending a line or a style with one, or a clip spoken before that needs its words timed, with nothing sent. A term is caught inside an address or a joined name too ("Acme" in `acme.com` and `AcmeCloud`), and each word of a Russian or Ukrainian one in its other cases ("Иван Петров" in "Ивану Петрову"). List a form that changes more than its ending ("Льва" for "Лев"), a nickname or another alphabet's spelling as a term of its own |
| `pronounce` | `{ "nginx": "engine x" }`: how the voice says a word; captions keep the written one. The checks and cues take the word heard either way, as written or as said, and the cloud voice's transcript is told to spell it as written |
| `heard` | `{ "sas": "sass", "super base": "supabase" }`: how the transcript spells a word or phrase the voice says right. A voice NOTE in `qa/report.json` gives the entry to add; the next run renders the same take again unless the entry moves a cue |
| `voice` | The narrator: `local` (the default: on this computer, no key, English only) or `openai` (the cloud voice: more natural, any language, needs an OpenAI API key). One of their voices by name also works: `af_heart` (the local default), `am_michael`, `bf_emma`, `bm_george`; `marin` (OpenAI's default), `cedar`; or both, as in `openai/cedar`. A video already voiced keeps its narrator until `voice` names another or `--respeak` runs, and either one needs a new take |
| `style` | The cloud voice's style prompt. The local voice has none |
| `language` | The narration's language as a two-letter code: `en`, `ru`, `uk` or another. The cloud voice's transcript is told it, so a short Ukrainian line is not heard as Russian. Without it, a narration is taken as Russian or Ukrainian when its letters show it (ы, э or ё; і, ї, є or ґ; and none from outside that alphabet), and anything else, Bulgarian and Serbian included, is left to the transcript to guess. Set on a video already voiced, it keeps the clips, and the next take or `--speak-only` transcribes them again |
| `quality` | `low` (more compressed, a web page recorded without the time in which nothing moves, and no checks afterwards except for `hide` terms), `normal` (the default) or `high` (less compressed, and a web page recorded at 3x instead of 2x, so a zoom is sharper). The resolution and the sound are the same at each. The next run renders the same take again when it is good enough for the new quality, and records one when it isn't |
| `music` | `true`, `false` or a file, overriding the audience |
| `zooms` | Changes to recorded zooms, by the id the render log prints, applied with `--mux-only`: `{ "line#1": { scale, at, ms, drop } }` |
| `cover` | `{ words, line, at, crop, style: "window" \| "closeup" }` or `{ image }`: the thumbnail. Without one, a public video's thumbnail is the opening card's words beside the window at the take's best still: a settled moment of a main view, full of content, with nothing the checks flag. The render log and `qa/report.json` give it as a `cover` to pin or change. `"card"` keeps the words alone |
| `speedUpWaits` | `false` keeps waits real time. By default a silence over 2.5 s between lines plays faster under a badge |
| `keys` | `false` leaves out the badges that show the keys `s.keys` and `s.press` pressed. `--mux-only` applies a change |
| `vertical` | `true` also makes `<slug>-vertical.mp4`, 1080×1920 for Shorts, Reels and TikTok: the title at the top, a square of the window that follows the pointer and the zooms, burned-in captions, cards filling the screen. A take recorded by an older explaincast has no pointer path, so its square stays in the middle except on zooms; `--fresh` records one. `--mux-only` applies a change |
| `youtube` | `{ hook: [], learn: [], tags: [] }` for `youtube.txt` |

## beats.js

```js
module.exports = {
  async setup({ page, context, video, dir, log }) {}, // off camera; a window target gets { pid, video, dir, log }
  async title(s, line) { await s.card("Short title"); }, // one per narration id
};
```

The runner waits for each line's clip plus a short gap before the next beat. A beat that outlasts its line delays the next one, and the checks call that dead air.

## The stage (`s`)

| Call | Notes |
| --- | --- |
| `s.click(sel, { at, ms, cue, settle, verify, verifyMs })` | Glides, then presses where the target is now. `verify` (a selector that must become visible, or an async fn) must pass or the press repeats, twice at most, then the take stops. Use it wherever a missed click would ruin the rest |
| `s.moveTo(sel, { at, ms, cue, after })` | `at` is `[x, y]` in the target, 0–1 inside it; outside that range rests the pointer beside it (`[0.5, 1.4]` sits just below). `cue` finishes the glide on that word |
| `s.drag(from, to, { at, dropAt, cue, ms, dragMs, hold, settle })` | Presses on `from`, carries it to `to` and lets go. `at` aims inside `from`, `dropAt` inside `to`; `cue` lands the pick-up on its word. The real pointer moves in steps, so drag-and-drop code sees a drag |
| `s.type(text, { words, after })` | `words: true` types in bursts, for long text |
| `s.press("Enter", { cue, badge })`, `s.keys("cmd+k", { cue, badge })` | Each press shows its keys as a badge under the window for a moment (`⌘ K`); `badge: false` leaves one out, video.json `"keys": false` all of them. `cue` presses on that word. On Linux and Windows press what the page expects there, `ctrl+k`. In `s.keys`, `backspace` erases on any computer, while `delete` is the key of that name: the same one on a Mac, forward delete on the others |
| `s.zoom(sel, { scale, at, ms, cue })`, `s.zoomOut({ ms, cue })` | 1.6–2 for a small control; stays until zoomed out, and a second zoom pans from the first. The crop stops at the canvas, so a target near an edge sits off-centre. A web take aims where the target is once the zoom lands, so it can zoom on something still sliding in. Use a few per video |
| `s.card(title, { hold, until, ms })` | Title left; the window's left 58% live at its right, so whatever a beat does behind a card shows there. In the vertical cut a card fills the screen. `until: "<cue>"` ends it on that word |
| `s.hideCursor()`, `s.showCursor()` | A card shows the cursor again when it ends |
| `s.waitFor(sel, timeout)`, `s.waitGone(sel, timeout)`, `s.until(fn, { timeout, label })` | `until` warns instead of stopping when it times out |
| `s.at("phrase")`, `s.hold(ms)`, `s.holdUntil(msIntoLine)`, `s.cueMs("phrase")` | The narration clock. `at` waits for a word, and warns when the beat is already past it |
| `s.warn(kind, message)`, `s.frame(name)`, `s.log(m)` | Warnings reach the checks; `frame` writes an extra image to `frames/` |

Web only: `s.page` is the Playwright page and `s.scrollTo(sel)` scrolls on camera. A target outside the view scrolls in by itself before a click or zoom. When a click opens a new page, the next step waits for that page's stylesheets, for 5 s at most, and not for its images. A link or a script that would open a new tab opens in the recorded page instead, so go on there. A window opened at a size of its own, such as a sign-in, stays a window: it is not in the recording, and the report notes it. `s.upload(sel, files, { verify, ...click })` clicks the control that opens the file picker and picks `files` (paths from the video folder); a headless take draws no picker, so the file is simply there.

At the end of every line, a web take warns when the pointer rests on a small control the line names, since it hides what the line is about.

## On a phone

With `"device": "iphone"` a web page gets 390×790 points under a drawn status bar, a touch screen and an iPhone's browser name, so it shows its mobile layout. The browser is still Chromium, so check anything only Safari does on a real phone.

- `s.click` taps. `s.drag` swipes, inside one element too: `s.drag("#row", "#row", { at: [0.9, 0.5], dropAt: [0.1, 0.5], dragMs: 500, hold: 0 })`. Start a swipe up from content, not from a bar that stays put. `s.scrollTo` scrolls without a finger.
- The finger is a soft dot, seen only while it moves or touches, so it never hides what a line is about. Nothing hovers.
- No on-screen keyboard is drawn when a beat types, and `s.press` shows no key badge unless it has `badge: true`.
- The whole phone is in the picture, so its text is small: `s.zoom` on what a line is about, at 1.6–2.
- In the vertical cut the screen fills the picture. It follows the finger down, a zoom slides to its target without cropping the sides, and a tap that opens another screen goes back to the top.

## Idea pages

`new.js --file page.html` writes a `treatment` to fill in in `video.json`, an empty stage to draw its scenes on, with the kit in `idea/`, and a beats.js whose `go()` runs a step of the page. Each beat calls a step on its word, and the take checks the page itself at the end of every line. [idea-pages.md](idea-pages.md) has the treatment, the markup and every `stage` call.

```js
async send(s) {
  await s.at("Send");
  await go(s, "send");
},
```

## Selectors

Web takes Playwright selectors: `role=button[name="Save"]`, `text=Reports`, `#id`. A role's name matches part of the label, so `[name="Start"]` also finds "Restart"; `[name="Start"s]` matches exactly. An element without an accessible name needs CSS and its text instead, such as `div[role=button]:has-text("Settings")`. Check that a selector finds one visible element before the take.

Window takes `"text=<words on screen>"`, read with Vision from the current frame, or `[x, y]` as fractions of the window; read coordinates off a dry run's frames.

## Length

A video runs for its lines, plus about 0.5 s per line, 0.5 s up front, and 1.8 s at the end, or a held end card's `ms` instead.

## Traps

- A cue near a line's start can't finish a 750 ms glide: shorten `ms` or put words before it.
- A web take is one window with no browser chrome.
- A window take shows the app's real content and the machine's real names. In a terminal, set a plain prompt before the take.
