# explaincast

**Give your coding agent a title and get a narrated explainer video back.** It has an AI voice, clicks that land on the spoken words, zooms, captions and chapters.

explaincast is an [Agent Skill](https://agentskills.io) for macOS, Linux and Windows. It works in Claude Code, Codex, Gemini CLI, Cursor, GitHub Copilot, OpenCode and other agents that read `SKILL.md` skills. You say what to explain, and the agent writes the script, records the screen, renders the MP4 and checks it. You never record your screen or your own voice.

[![How explaincast works, a 2-minute video made with explaincast](docs/how-it-works.jpg)](https://youtu.be/inHJLU1rwVw)

*How explaincast works, made with explaincast itself. Click the image to watch it on YouTube.*

Another example: [lpm in 3 minutes](https://youtu.be/hM9ArXSLITo), a tour of dev servers, Claude Code and Codex in one window.

## Why use it

Use it for product demos, tutorials, client walkthroughs, or to understand something yourself, such as how a codebase or a planned feature works.

- **Records what you have.** A website or web app, also [as a phone shows it](#phone-screens), an idea drawn as an HTML page, or a desktop app (experimental, on a Mac).
- **Stays in time.** Every line is voiced first and the take is recorded to the real clip lengths, so each action happens as it is said.
- **Easy to change.** Ask for an edit and only the lines you changed are voiced again.
- **Checks itself.** Each video is checked for your personal details, error text, skipped words, long silences and loudness.
- **No API key needed.** The default voice runs on your computer. [Cloud voices](#voice) are optional.
- **Ready to publish.** You get caption files, a transcript, chapters, a thumbnail, a YouTube description and, if you ask, a vertical cut.

## Requirements

| Requirement | How to get it |
| --- | --- |
| Node.js | Tested on 22 and 24. OpenAI's realtime voices need 22 or newer |
| ffmpeg, on a Mac | `brew install ffmpeg` |
| Xcode Command Line Tools, on a Mac | `xcode-select --install` |
| Playwright, on a Mac | `npm install -g @playwright/cli` (tested on 0.1.17) |

On Linux and Windows you only need Node.js. explaincast installs the rest for your user account: Playwright, a text reader for its checks and, if you have none, ffmpeg.

Every run checks your computer first and tells you what is missing and how to fix it. The first runs also download Playwright's Chromium and the local voice (about 1 GB). On a Linux server, Chromium may need system libraries that only an administrator can install, and the check prints the command. To set everything up ahead of the first video, run `node skills/explaincast/scripts/setup.js`.

## Install

### Claude Code

```text
/plugin marketplace add gug007/explaincast
/plugin install explaincast@explaincast
```

### Other agents

Use the [skills CLI](https://github.com/vercel-labs/skills), which asks which of your agents to add it to:

```sh
npx skills add gug007/explaincast -g
```

`-g` installs it for all your projects. Leave it out to install it only in the current one. To choose the agent yourself, add `-a codex` (or `gemini-cli`, `cursor`, `github-copilot`, `opencode`).

<details>
<summary>Install by hand</summary>

Clone the repository and link the skill into your agent's skills folder. For Codex and many other agents that is `~/.agents/skills/`:

```sh
git clone https://github.com/gug007/explaincast.git
mkdir -p ~/.agents/skills
ln -s "$PWD/explaincast/skills/explaincast" ~/.agents/skills/explaincast
```

</details>

### Update

| Installed with | Command |
| --- | --- |
| Claude Code | `claude plugin marketplace update explaincast`, then `claude plugin update explaincast@explaincast` |
| skills CLI | `npx skills update explaincast -g` |

## Quick start

In Claude Code:

```text
/explaincast How checkout works
```

In Codex, type `$explaincast How checkout works`. In other agents, ask for it by name: "Use explaincast to make a video of how checkout works."

The agent picks how to record it and who it is for, or you can say so in your own words or with flags:

```text
/explaincast How checkout works --url http://localhost:3000 --for client
/explaincast How refunds reach your bank --file page.html --for me
/explaincast Three tips for faster search --url https://example.com --vertical
```

To change something, ask the agent, as in "make the intro shorter" or "zoom in on the total".

Recording happens in real time, and rendering and checking follow, so expect to wait several times the video's length. A video of 3:47 took about 14 minutes. While it works, `progress.json` in the video's folder says the step, the percentage and the time left, so you can ask your agent how long it will be. For a first look much sooner, ask for [`low` quality](#quality).

> [!TIP]
> If another Claude Code skill is also called `explaincast`, use the full name, `/explaincast:explaincast`.

## Options

### What to record

| You want a video of | Flag | What happens |
| --- | --- | --- |
| A website or web app | `--url <url>` | Runs headless, so you can keep using your computer |
| An idea, architecture, process or planned feature | `--file page.html` | The agent draws scenes for that subject alone, each as the thing it really is, and acts every step out in them. Also headless |
| A desktop app, terminal or editor | `--app "<name>"` | **Experimental, and only on a Mac.** Takes over your real pointer and keyboard, so leave the Mac alone while it records |

A desktop app also needs `brew install cliclick`, and your terminal app needs the Screen Recording, Accessibility and Automation (System Events) permissions. If the app has a web version, record that with `--url` instead.

### Who it is for

| `--for` | Title cards | Music | Extras | If a private detail shows |
| --- | --- | --- | --- | --- |
| `public` (default) | Yes | Yes | Chapter list, thumbnail, `youtube.txt` | The check fails |
| `client` | Yes | No | Chapter list | The check fails |
| `me` | No | No | Tighter pacing | The check warns |

### Quality

| `--quality` | Picture | How long it takes |
| --- | --- | --- |
| `low` | More compressed | The shortest. A web page or an idea is recorded without the time in which nothing moves, which is most of it, and the finished video is not checked |
| `normal` (default) | Good for most videos | Recorded in real time |
| `high` | Less compressed, and a web page or an idea is recorded in more detail, so text stays sharp in a zoom | The longest. Recorded in real time, and rendering takes two to three times as long |

You can also ask in your own words, as in "make a quick draft" or "make it the best quality", and change your mind later: the voice and the script stay the same. The resolution is the same at every quality: 2560×1440, and 1080×1920 for the vertical cut. A desktop app is always recorded in real time.

### Phone screens

Add `--device iphone` to a website or web app, or ask for its phone version:

```text
/explaincast Buy a plant on your phone --url https://example.com --device iphone --vertical
```

The site gets an iPhone's screen size and a touch screen, so it shows its real mobile layout. The video draws the phone around it, with a finger that taps and swipes instead of a mouse pointer, and in the vertical cut the phone's screen fills the picture. It records websites and web apps, not apps installed on a phone, and no on-screen keyboard is drawn.

### Vertical video

Add `--vertical`, or ask for a Short, a Reel or a TikTok. You also get a 1080×1920 cut made from the same take: the title at the top, a square of the window that follows the pointer and the zooms, and big captions with the spoken word lit. Everything stays clear of the areas those apps cover with their own buttons.

## What you get

Each video has its own folder, `~/Movies/explaincast/<slug>/` on a Mac and `~/Videos/explaincast/<slug>/` on Linux and Windows:

| File | What it is |
| --- | --- |
| `<slug>.mp4` | The video, 2560×1440 at 30 fps. It carries its captions, off until the viewer turns them on, and in `public` and `client` videos its chapters |
| `<slug>-vertical.mp4` | The vertical cut, if you asked for one |
| `progress.json` | How far the last run got: `state` (`working`, `done`, `failed` or `stopped`), the step, `percent` and `secondsLeft`, with the lpm `project` and `tab` it was started from |
| `<slug>.srt`, `<slug>.vtt` | The same captions as files, for YouTube or a web page. They are burned in only in the vertical cut |
| `transcript.txt` | The script as text |
| `chapters.txt` | Chapter times and names, for `public` and `client` videos |
| `thumbnail.jpg`, `youtube.txt` | A thumbnail and a description to paste, for `public` videos |
| `qa/report.json`, `qa/sheet.jpg` | What the checks found, and a contact sheet of every line, card and zoom. Not made at `low` quality |
| `video.json`, `beats.js` | The source: the narration and settings, and what happens on each line |

## How it works

1. **Script.** The agent learns the subject, then writes the narration in `video.json` and the actions in `beats.js`.
2. **Voice.** Every line is spoken and its words are timed, so an action can land on a word.
3. **Check and dry run.** The actions of a web page or an idea are tried in seconds, then in a free run on the real timing. Both stop a mistake before the full take.
4. **Record and render.** The take is recorded, then the zooms, cards, captions and sound are added. A clean dry run is used as the take.
5. **Review.** The checks write `qa/report.json`, and the agent fixes what they find. `low` quality skips this.

## Voice

By default the narration is spoken on your computer by [Kokoro](https://huggingface.co/hexgrad/Kokoro-82M), and [Whisper](https://github.com/openai/whisper) times its words. This local voice needs no key, sends nothing anywhere and speaks English only. It is kept in the `voice` folder of [explaincast's cache](#where-things-are-kept).

A cloud voice from OpenAI or Google sounds more natural and speaks other languages. It needs your own API key, which the provider may bill for. [Set up a key](#set-up-your-openai-key), then ask the agent for the cloud voice or choose it yourself:

| For | Set |
| --- | --- |
| One video | `"voice": "openai"` in its `video.json` |
| New videos in a project | `"voice": "openai"` in the project's [`.explaincast.json`](#project-defaults) |
| Every video | `"voice": "openai"` in your [`settings.json`](#your-own-settings), or `export EXPLAINCAST_VOICE=openai` in your `~/.zshrc` |

The first one set wins, in the order of the table, and `settings.json` wins over `EXPLAINCAST_VOICE`. A video already voiced keeps its voice until its `video.json` names another.

### Choose a voice

`voice` also takes a voice's name:

- **Local:** `af_heart` (the default), `am_michael`, `bf_emma` or another English [Kokoro voice](https://huggingface.co/hexgrad/Kokoro-82M/blob/main/VOICES.md).
- **OpenAI:** `marin` (the default) or `cedar`.

For any other cloud model, write `<provider>:<model>/<voice>`:

| Provider | Models | Example |
| --- | --- | --- |
| OpenAI, realtime | `gpt-realtime-2.1-mini`, `gpt-realtime-2.1` | `openai:gpt-realtime-2.1/cedar` |
| OpenAI, speech | `gpt-4o-mini-tts`, `tts-1-hd`, `tts-1` | `openai:tts-1-hd/nova` |
| Google, Gemini | `gemini-3.8-flash-tts` (what `google` means), `gemini-3.8-flash-lite-tts`, `gemini-3.1-flash-tts-preview`, with voices like `Kore`, `Puck` or `Charon` | `google:gemini-3.8-flash-tts/Kore` |
| Google Cloud Text-to-Speech | `google-chirp3-hd`, `google-studio`, `google-neural2`, `google-wavenet`, `google-standard`, `google-chirp-hd`, `google-polyglot`, with the voice's full name | `google:google-neural2/de-DE-Neural2-B` |

> [!IMPORTANT]
> OpenAI turns its speech models off on January 6, 2027. Until then `openai` means `gpt-4o-mini-tts`. From that day, `openai` and all three speech models use `gpt-realtime-2.1-mini` instead.
>
> Finished videos still play. Changing one after that day means paying to voice every line again, so make changes before it. Until then, each run with one of these models says what will happen to that video.

Google gives no word timings. With a Google voice, OpenAI's Whisper times the words if you have an OpenAI key. Otherwise the local Whisper does, and it hears English only.

### Set up your OpenAI key

Only a cloud voice needs a key, and you save it once.

1. **Get a key.** Sign in at [platform.openai.com/api-keys](https://platform.openai.com/api-keys), click **Create new secret key** and copy it. The API is billed per use, so the account needs a payment method or credits under [Billing](https://platform.openai.com/settings/organization/billing).
2. **Save it.** Run the command for your system in a terminal, paste the key when it says `Key:` and press Return. Nothing shows as you paste.

   On a Mac, this puts it in your Keychain:

   ```sh
   printf 'Key: '; read -rs k; echo; security add-generic-password -s explaincast -a openai -U -w "$k"; unset k
   ```

   On Linux and Windows, run this from the skill's folder. It says `saved` when it worked, and puts the key in Windows Credential Manager, or on Linux in a file only you can read:

   ```sh
   node scripts/key.js openai
   ```

3. **Check it worked, on a Mac.** This prints `saved` without showing the key:

   ```sh
   security find-generic-password -s explaincast -a openai >/dev/null && echo saved
   ```

Run step 2 again to replace the key. To remove it, run `security delete-generic-password -s explaincast -a openai` on a Mac, delete `explaincast/openai` in Credential Manager on Windows, or delete `~/.config/explaincast/keys/openai` on Linux.

> [!WARNING]
> Never paste a key into your agent's chat. Don't paste it at the prompt of `security add-generic-password ... -w` either: that prompt keeps only the first 128 characters, and OpenAI keys are longer.

### Google and other ways to save a key

For Google, use the same commands with the account name from this table in place of `openai`:

| Voice | Where to get the key | Account name | Environment variable |
| --- | --- | --- | --- |
| OpenAI | [OpenAI API keys](https://platform.openai.com/api-keys) | `openai` | `OPENAI_API_KEY` |
| Gemini | [Google AI Studio](https://aistudio.google.com/apikey) | `gemini` | `GEMINI_API_KEY` |
| Google Cloud | [Google Cloud credentials](https://console.cloud.google.com/apis/credentials), on a project with the Cloud Text-to-Speech API and billing turned on | `google-cloud` | `GOOGLE_CLOUD_API_KEY` |

To use an environment variable instead, add a line such as `export OPENAI_API_KEY=sk-...` to your `~/.zshrc` or `~/.bashrc` and open a new terminal; on Windows, run `setx OPENAI_API_KEY sk-...`. When it is set, it is used instead of the saved key. If you use [lpm](https://lpm.cx), you can pick the voice and add the keys in its Video settings window.

## Configuration

### Project defaults

Put a `.explaincast.json` at your project's root to give each new video the same start. Every field is optional:

```json
{
  "target": { "type": "web", "url": "http://localhost:3000" },
  "for": "client",
  "brand": "Acme",
  "hide": ["Project Falcon"],
  "look": {
    "canvas": "#0e2a3c",
    "ink": "#ffffff",
    "font": "brand/Sans-Bold.woff2",
    "logo": "brand/logo.svg"
  }
}
```

| Field | What it sets |
| --- | --- |
| `target` | What to record when you give no target flag |
| `for` | The [audience](#who-it-is-for) |
| `brand` | The words on the closing card |
| `look` | A brand's look. `canvas` and `ink` are the background and text colours, `font` is a font file or an installed font's name, and `logo` goes on the closing card. Paths start at this file's folder |
| `hide` | Terms that must not show or be sent to a cloud voice |
| `pronounce`, `heard` | How the voice says a word, and how the transcript may spell it |
| `voice`, `style`, `language` | The voice, how a cloud voice should sound, and the narration's language as a two-letter code |
| `quality` | `low`, `normal` or `high`, as in [Quality](#quality) |
| `target` | What is recorded. Add `"device": "iphone"` for a [phone screen](#phone-screens) |
| `vertical` | `true` to also make the vertical cut |

Without a `look`, every video uses explaincast's own: a warm canvas and a serif title. That is fine for client work too.

A video that already exists has its own `video.json`, so change it there. All its fields are in [reference/beats.md](skills/explaincast/reference/beats.md).

### Your own settings

`settings.json` in [explaincast's settings folder](#where-things-are-kept) holds what you want in every project. It is outside the skill's folder, so updates keep it:

```json
{
  "voice": "openai",
  "pronounce": { "lpm": "l p m" },
  "heard": { "clod": "Claude" }
}
```

`voice` is read on every run. `pronounce` and `heard` go into each new video, and a project's entries for the same words win. Apps that make videos with explaincast, like lpm, keep the voice you pick in their settings here too.

### Where things are kept

| | macOS | Linux | Windows |
| --- | --- | --- | --- |
| Videos | `~/Movies/explaincast` | `~/Videos/explaincast` | `%USERPROFILE%\Videos\explaincast` |
| Settings | `~/Library/Application Support/explaincast` | `~/.config/explaincast` | `%APPDATA%\explaincast` |
| Cache | `~/Library/Caches/explaincast` | `~/.cache/explaincast` | `%LOCALAPPDATA%\explaincast` |

### Environment variables

| Variable | What it does |
| --- | --- |
| `EXPLAINCAST_DIR` | Where videos go, instead of the folder above |
| `EXPLAINCAST_VOICE` | The voice, when neither the video nor `settings.json` names one |
| `OPENAI_API_KEY`, `GEMINI_API_KEY`, `GOOGLE_CLOUD_API_KEY` | Keys for the cloud voices |
| `PLAYWRIGHT_CORE`, `CHROME` | Paths to a `playwright-core` package and a Chromium to use instead of the ones it finds |

## Privacy

- **The local voice sends nothing.** A cloud voice sends your narration to OpenAI or Google for speech, and the spoken clips to OpenAI for word timing when you have an OpenAI key. Check before narrating anything confidential with it.
- **explaincast doesn't upload the recording.** Your coding agent does read the script and look at still frames to review the video, so those go to the agent's model provider.
- **Nothing is blurred.** The checks flag your own account details, any email address and the terms in `hide`, but they know no other names. At `low` quality they run only when you have set `hide`, so make the video at `normal` or `high` before you share it. For client work, record demo or staging data, or answer the app's requests with saved data (`mock` in [reference/beats.md](skills/explaincast/reference/beats.md)).

## Troubleshooting

| Problem | What to do |
| --- | --- |
| `preflight: missing` | Do the step listed beside each item, then run it again |
| OpenAI refused the API key (401) | The key is wrong or was cut short when saved. [Save it again](#set-up-your-openai-key) |
| The OpenAI account is out of credit (429) | Add credits or a payment method under [Billing](https://platform.openai.com/settings/organization/billing) |
| The local voice speaks English only | Use a [cloud voice](#voice) for other languages |
| A name is said wrong | Ask the agent to add it to `pronounce` |
| A desktop recording is refused | Unlock the screen, allow the permissions it names, then restart your terminal app |
| The app or its data changed since the last take | Ask for a fresh recording, since an unchanged script reuses the last clean one |

For anything else, [open an issue](https://github.com/gug007/explaincast/issues).

## Development

```text
.claude-plugin/            Claude Code plugin and marketplace manifests
skills/explaincast/
  SKILL.md                 The workflow the agent follows
  reference/               video.json, beats.js and the idea-page kit
  scripts/                 new.js starts a video; take.sh (take.js) checks, records and renders it
  idea/                    Starter page and kit for idea videos
  music/                   Where the music track is downloaded
test/                      Unit tests
.github/                   The checks that run on every pull request, with the video they render
```

Run the tests from the repository's root. They need the [requirements](#requirements) above, but no API key:

```sh
node --test test/*.test.js
```

Every pull request runs them on GitHub, and also records and renders one short video that is already voiced. To do the same on your computer:

```sh
node .github/render-sample.js
```

You can also run the scripts without an agent. `new.js` creates the video's folder with placeholders to fill in, and `take.sh` takes that folder or its name:

```sh
skills/explaincast/scripts/new.js "How checkout works" --url http://localhost:3000
# Fill in video.json and beats.js in ~/Movies/explaincast/how-checkout-works/, then:
skills/explaincast/scripts/take.sh how-checkout-works --speak-only   # voice the lines
skills/explaincast/scripts/take.sh how-checkout-works --no-audio     # free dry run
skills/explaincast/scripts/take.sh how-checkout-works                # record and render
```

On Windows, run them with Node: `node skills/explaincast/scripts/new.js …` and `node skills/explaincast/scripts/take.js …`.

Run `take.sh` with no arguments to list its flags. For more detail, see:

- [SKILL.md](skills/explaincast/SKILL.md): the full workflow and its rules.
- [reference/beats.md](skills/explaincast/reference/beats.md): every `video.json` field and beat call.
- [reference/idea-pages.md](skills/explaincast/reference/idea-pages.md): how to draw an idea video's scenes.

## License

explaincast is released under the [MIT License](LICENSE).

Public videos use "Vastness" by Andrew Ev from [Mixkit](https://mixkit.co/license/#musicFree), free for use in videos. Mixkit's terms forbid redistributing the file, so it is not in this repository: the first public video downloads it. Set `"music": false` in `video.json` to go without. The idea kit's icons are from Lucide, under [their own license](skills/explaincast/idea/LICENSE-lucide.txt).
