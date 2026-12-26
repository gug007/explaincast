---
name: explaincast
description: Makes a narrated explainer video of anything on screen, from a website or web app to an idea drawn as an HTML page or a desktop app. Title in; MP4 out, with an AI voice, clicks that land on the spoken words, zooms, captions and chapters. Use when the user wants a tutorial, walkthrough, demo, screencast or "show how it works" video, whether for the public, for a client, or to understand something themselves, including a vertical one for Shorts, Reels or TikTok.
argument-hint: '<what to explain> [--url <url> | --file <page.html> | --app <name>] [--for public|client|me] [--vertical]'
allowed-tools: Bash(${CLAUDE_SKILL_DIR}/scripts/new.js *) Bash(${CLAUDE_SKILL_DIR}/scripts/take.sh *)
---

# explaincast

A video is a folder in `~/Movies/explaincast/<slug>/` (`EXPLAINCAST_DIR` moves it) holding two files you write: `video.json`, the narration, target and audience, and `beats.js`, what happens on each line. Every line is voiced first and the take is recorded to the real clip lengths, so each action lands on its word.

`${CLAUDE_SKILL_DIR}` below is this skill's folder, the one holding this SKILL.md. If it still reads as a variable, put that folder's absolute path in its place. Run the scripts from the user's project folder, not this one, since `new.js` looks there for `.explaincast.json`.

macOS only. `take.sh` checks the machine before every run and names whatever is missing.

## Voice

The narrator is the local voice unless the video names another or the user picked one for every video (`voice` in `~/Library/Application Support/explaincast/settings.json`, else `EXPLAINCAST_VOICE`). The local voice runs on the Mac, needs no key, sends nothing anywhere and speaks English only. The first run that voices a line downloads it, about 1 GB, so give that run a timeout of ten minutes or more.

The cloud voice, OpenAI's or Google's, sounds more natural and speaks other languages. Use it when the user asks for it or for better audio, or when the narration isn't in English: set `"voice": "openai"` in `video.json`, then voice and take again. A cloud voice can also name a model and one of its voices, as the user can pick in lpm's Video settings: `"google:gemini-3.8-flash-tts/Kore"`, `"google:google-chirp3-hd/en-US-Chirp3-HD-Kore"` (Cloud Text-to-Speech) or `"openai:gpt-realtime-2.1-mini/marin"`. Each needs the user's own key: OpenAI's, a Gemini key for `gemini-*`, a Google Cloud key for `google-*`. A Google voice's words are timed by OpenAI's Whisper when there is an OpenAI key, else by the local voice's, which hears English only. If a key is missing, give the user the steps `take.sh` prints and wait for them to finish. Never ask for the key in the chat or run the Keychain command for them, since it prompts for the key.

A video keeps the voice its clips were spoken by until `voice` names another or `--respeak` runs.

## Workflow

1. Turn the request into a short, clean title. Use the target and audience it names; otherwise pick the target that fits the subject (see Target) and default to `public`, asking only when the subject leaves the target unclear. Then run `${CLAUDE_SKILL_DIR}/scripts/new.js "<title>" <target flag> [--for <audience>] [--brand "<closing card>"] [--card "<short title>"] [--slug <slug>] [--quality low|normal|high] [--vertical]`. It prints the video's folder. Pass `--quality` when the user asks for a quick draft or for the best picture (see Quality), and `--vertical` when they ask for a vertical video, a Short, a Reel or a TikTok (see Vertical).
2. Learn the subject from its source or by using it, then write `video.json`. For an idea, write its `treatment` first: what the subject is made of, its look, its scenes. [reference/beats.md](reference/beats.md) has every field and call.
3. As soon as the narration is written, start `${CLAUDE_SKILL_DIR}/scripts/take.sh <folder> --speak-only` in the background. While it voices the lines, write `beats.js`, and for an idea first draw the treatment's scenes in the page. When it finishes, it prints the video's real length. Every later run reuses each clip whose text is unchanged, so a line changed after that needs `--speak-only` again. Let it finish before step 4.
4. At `low` quality, skip this step for a web or idea target: step 5 records it about as fast as this step's check, and stops at a beat that fails in the same way. Otherwise run `${CLAUDE_SKILL_DIR}/scripts/take.sh <folder> --no-audio`, a free dry run that proves every beat on the real timing. For a web or idea target it starts with a check that walks the beats in seconds, recording nothing, and stops there when a beat would fail or a warning would come. Fix that and run it again. `--check` runs the check alone, and `--no-check` skips it. `frames/` shows the window at each line's end, without cards or zooms. A dry run on step 3's clips with no warnings is kept as the take. It plays the narration in real time, so for a video longer than about seven minutes start it in the background too.
5. Start `${CLAUDE_SKILL_DIR}/scripts/take.sh <folder>` in the background to record and render, and wait for it to finish. When the current take or a kept dry run had no warnings and `video.json`, `beats.js`, the clips and an idea's page are unchanged since, it renders that recording again without recording. Changes to `music`, `look`, `zooms`, `keys`, `speedUpWaits`, `cover`, `youtube`, `hide`, `title`, `brand`, `vertical` or a line's `chapter` still count as unchanged, a change of `quality` does when the take is good enough for it (see Quality), and so does a `heard` entry that moves no word's timing. Otherwise it checks the beats, records in real time and then renders and checks the video, which together take several times the length step 3 printed (a 3:47 video took about 14 minutes), longer than a command in the foreground may run. Pass `--fresh` to record anyway, as after a change to the app or its data since that recording.
6. Fix every warning, read `qa/report.json`, and look at `qa/sheet.jpg`, which has a tile for each line, card and zoom, and at `thumbnail.jpg`, whose moment the report's `thumbnail` names. A FAIL means the video isn't ready. A pass covers only what the report lists, so judge the tiles yourself.
7. End the reply with the MP4's absolute path on a line of its own, whole as the run's `done ->` line prints it, so it opens with a click; never a folder followed by file names. For a vertical video, end with the `vertical ->` line's path instead, with the landscape MP4's on the line before it. When the run's last lines name the local voice, also add this note to every such reply, as a paragraph of its own on two lines, worded and formatted exactly:

   ```
   🎙 **Want a more natural voice?**
   This video uses the local voice. Add an OpenAI API key, then say `use cloud voice` and I'll record it again.
   ```

Any other change to the narration or the beats needs a new take. `--mux-only` renders the last take again without recording, whatever has changed since. `--respeak` voices every line again, for a clip that came out wrong. With an OpenAI or Gemini voice, each run that has it pays for every line, so pass it once, with `--speak-only`, and leave it out of the runs after that. If that run stops partway, a run without it keeps the old clips of the lines it hadn't reached. To change the narrator, set `voice` instead: a run that stops then picks up where it left off.

## Target

| Subject | Flag | Know that |
| --- | --- | --- |
| Website, web app | `--url <url>` | Headless, so the Mac stays free. Start any server first, and log in from `setup`. |
| Idea, architecture, process, planned feature | `--file page.html` | No template and no box-and-arrow diagram: `new.js` writes an empty stage and a `treatment` to fill in. Every video gets scenes drawn for its own subject, each as the thing it really is (a receipt, a calendar, the product's screen), in a look taken from that subject, and every line acts something out in them ([reference/idea-pages.md](reference/idea-pages.md)). |
| Desktop app, terminal, editor | `--app "<name>"` | Experimental. Takes over the real pointer and keyboard: tell the user first and have them leave the Mac alone. |

When a desktop app also has a web build or a demo mode, record that with `--url`: the same UI on sample data, headless.

## Quality

`"quality"` in `video.json` (`new.js --quality`) sets how sharp the picture is and how long the video takes to make. The voice and the music are the same at every level.

| `quality` | Picture | How it is made |
| --- | --- | --- |
| `low` | 1280×720 | A web or idea target is recorded without the time in which nothing moves, usually most of it, and every render step is faster |
| `normal` (default) | 2560×1440 | Recorded in real time |
| `high` | 3840×2160 | Recorded in real time, a web or idea target at 3x instead of 2x, so text stays sharp in a zoom. Rendering takes two to three times as long |

Use `low` when the user wants the video soon, a draft or a first look, and `high` when they ask for the best picture or 4K. Otherwise leave it out. A desktop app is always recorded in real time and at its screen's own sharpness, so there `quality` changes only the render. The vertical cut stays 1080×1920.

- To change it, edit `video.json` and run step 5 again. A take is reused for any quality that needs no more than it has: a `normal` one for `low`, a `high` one for all three. A `low` one is recorded again for the others, and a web or idea target's `normal` one for `high`.
- At `low`, what a page does by itself in the middle of a wait, such as a message that closes after four seconds, happens later than it would. If a line is about that, use `normal`.
- When the video is `low`, say so in the reply, and that you can make it again at `normal` or `high`.

## Vertical

`"vertical": true` in `video.json` (`new.js --vertical`) also makes `<slug>-vertical.mp4`, 1080×1920 for Shorts, Reels and TikTok, from the same take and soundtrack as the landscape MP4. The title sits at the top, under the brand or the chapter it is in. Below it is a square of the window that follows the pointer and pushes in on the take's zooms, and below that the narration as big captions with the spoken word lit. Cards fill the screen. The square shows the window's full height but only about half its width, so in a vertical video:

- Keep what a line is about near where the pointer works, and zoom on what sits far from it.
- When the video is mostly for the vertical cut, a narrower `target` (`"width": 700`) puts more of the window in the square.

`qa/report.json` has a `vertical` entry. Its other checks and `qa/sheet.jpg` cover the landscape MP4, so look at a few frames of the vertical one too.

## Audience

| `--for` | Cards | Music | Extras | Privacy hits |
| --- | --- | --- | --- | --- |
| `public` (default) | yes | yes | chapter list, thumbnail, `youtube.txt` | FAIL |
| `client` | yes | no | chapter list | FAIL |
| `me` | no | no | tighter pacing | WARN |

Every audience, `client` included, uses explaincast's own look by default: a warm canvas, a serif and soft colour pools behind the cards, the thumbnail and the window. A client video needs no `look`; leave it out to keep the default. For a client's brand, set `look` (its colours, a font file and a logo for the closing card, see [reference/beats.md](reference/beats.md)) from what the user gives you, and never guess a brand's colours.

A project can set defaults in `.explaincast.json` at its root: `target`, `for`, `brand`, `look`, `hide`, `pronounce`, `heard`, `voice`, `style`, `language`, `quality`, `vertical`. The user's own `pronounce` and `heard` entries, in `settings.json` beside `voice`, go into every new video under the project's. When a video needs an entry for a name that will come up again, such as a product or a person, add it to `settings.json` as well.

## Rules

- Say a control's name, then click it on that word (`cue`). A beat that runs past its word warns, and a late click reads as a mistake.
- Rest the pointer beside what a line is about, never on it. A pointer on a small target hides it. A web take warns when it rests on a control the line names; a window take can't tell.
- Check every claim the narration makes against the real product. Sample data or a demo build can behave differently.
- Write for the person who will use the thing, not the one who built it: what they do, what they see and what they get, in plain words. Say how it works underneath only when the request asks for the internals.
- Keep each video standalone: no teasers, and no YAML, config or CLI detail unless that is the topic.
- The checks flag the user's own details, any email address and `hide` terms, but know no other names, and nothing is blurred. For client work, record demo or staging data, or answer the app's requests with saved data (`mock`), and list the client's sensitive terms in `hide`. A web video that shows dates or "3 minutes ago" sets `clock`, so every take shows the same.
- The cloud voice sends the narration to OpenAI, or to Google and (for word timing) OpenAI. Check before voicing anything confidential with it. The local voice sends nothing.
- `setup` runs off camera. Read credentials from the environment there, never from `video.json` or `beats.js`.
