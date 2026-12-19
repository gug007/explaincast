# explaincast

Give your coding agent a title and get a narrated explainer video back: an AI voice, clicks that land on the spoken words, zooms, captions and chapters.

Use it for walkthroughs, product demos, tutorials or explaining an idea, without recording your screen or your own voice. It records a website or web app, or an idea drawn as an HTML page. It can also record a desktop app, which is experimental for now.

[![How explaincast works, a 2-minute video made with explaincast](docs/how-it-works.jpg)](https://youtu.be/inHJLU1rwVw)

*How explaincast works, made with explaincast itself. Click the image to watch it on YouTube.*

Another example: [lpm in 3 minutes](https://youtu.be/hM9ArXSLITo), a tour of dev servers, Claude Code and Codex in one window.

## Install

explaincast is an [Agent Skill](https://agentskills.io), so it works in Claude Code, Codex, Gemini CLI, Cursor, GitHub Copilot, OpenCode and other agents that read `SKILL.md` skills.

In Claude Code, install it as a plugin:

```
/plugin marketplace add gug007/explaincast
/plugin install explaincast@explaincast
```

In any other agent, install it with the [skills CLI](https://github.com/vercel-labs/skills). It finds the agents on your Mac and asks which ones to add it to:

```
npx skills add gug007/explaincast -g
```

`-g` installs it for all your projects. Leave it out to install it only in the current project, or add `-a codex` (or `gemini-cli`, `cursor`, `github-copilot`, `opencode`) to choose the agent. To install by hand instead, clone this repo and link `skills/explaincast` into your agent's skills folder, such as `~/.agents/skills/` for Codex or `~/.gemini/skills/` for Gemini CLI.

You also need:

| Requirement | How to get it |
| --- | --- |
| macOS | Capture and the checks use its screen and text recognition APIs |
| Node.js | Tested on 24 |
| ffmpeg | `brew install ffmpeg` |
| Xcode Command Line Tools | `xcode-select --install` |
| Playwright | `npm install -g @playwright/cli` (tested on 0.1.17). Its Chromium downloads on the first run |

Every run checks the machine first and tells you what is missing. No account or API key is needed: the voice runs on your Mac.

### Voice

By default the narration is spoken on your Mac by [Kokoro](https://huggingface.co/hexgrad/Kokoro-82M), and [Whisper](https://github.com/openai/whisper) times its words. It needs no key and sends nothing anywhere. The first video downloads both into `~/Library/Caches/explaincast/voice`, about 1 GB. The local voice speaks English only.

For better audio, use the cloud voice from OpenAI. It sounds more natural and speaks other languages, and it needs your own API key ([set it up](#set-up-your-openai-key) once). Then ask the agent for the cloud voice, or choose it yourself:

| For | Set |
| --- | --- |
| One video | `"voice": "openai"` in its `video.json` |
| A project | `"voice": "openai"` in `.explaincast.json` at its root |
| Every video | `{ "voice": "openai" }` in `~/Library/Application Support/explaincast/settings.json`, or `export EXPLAINCAST_VOICE=openai` in your `~/.zshrc` |

`settings.json` is read on every run and wins over `EXPLAINCAST_VOICE`, so a change there reaches agents that are already running. It lives outside the skill's folder, so updating the skill keeps it. Apps that make videos with explaincast, like [lpm](https://lpm.cx), keep the voice you pick in their settings there.

The same file can hold the words you want said or heard your way in every video, such as product names and people's names: `{ "pronounce": { "lpm": "l p m" }, "heard": { "clod": "Claude" } }`. Each new video starts with them, under its project's `.explaincast.json`.

`voice` also takes a voice's name: `af_heart` (the local default), `am_michael`, `bf_emma` or another English [Kokoro voice](https://huggingface.co/hexgrad/Kokoro-82M/blob/main/VOICES.md) for the local one, and `marin` (the default) or `cedar` for OpenAI's. A video already voiced keeps its voice until you name another.

The cloud voice can also be another of OpenAI's or Google's speech models, named `<provider>:<model>/<voice>`:

| Provider | Models | Example |
| --- | --- | --- |
| OpenAI, speech | `gpt-4o-mini-tts` (what `openai` means), `tts-1-hd`, `tts-1`. OpenAI turns these off on January 6, 2027; from then on they speak with `gpt-realtime-2.1-mini` | `openai:tts-1-hd/nova` |
| OpenAI, realtime | `gpt-realtime-2.1-mini`, `gpt-realtime-2.1` | `openai:gpt-realtime-2.1/cedar` |
| Google, Gemini | `gemini-3.8-flash-tts` (what `google` means), `gemini-3.8-flash-lite-tts`, `gemini-3.1-flash-tts-preview`, with voices like `Kore`, `Puck` or `Charon` | `google:gemini-3.8-flash-tts/Kore` |
| Google Cloud Text-to-Speech | `google-chirp3-hd`, `google-studio`, `google-neural2`, `google-wavenet`, `google-standard`, `google-chirp-hd`, `google-polyglot`, with the voice's full name | `google:google-neural2/de-DE-Neural2-B` |

A Gemini voice needs a Gemini key from [Google AI Studio](https://aistudio.google.com/apikey), saved as below under `-a gemini` (or `GEMINI_API_KEY`). A Cloud voice needs a [Google Cloud API key](https://console.cloud.google.com/apis/credentials) on a project with the Cloud Text-to-Speech API and billing turned on, under `-a google-cloud` (or `GOOGLE_CLOUD_API_KEY`). Google gives no word timings, so a Google voice's words are timed by OpenAI's Whisper when you have an OpenAI key, and otherwise by the local voice's, which hears English only. In lpm, pick the voice and add the keys in its Video settings window.

### Set up your OpenAI key

Only the cloud voice needs this. Its speech and word timing come from OpenAI, on your own API key. You do this once.

1. **Get a key.** Sign in at [platform.openai.com/api-keys](https://platform.openai.com/api-keys), click **Create new secret key** and copy it. It starts with `sk-`. The API is billed per use, so the account needs a payment method or credits under [Billing](https://platform.openai.com/settings/organization/billing).
2. **Save it in your Mac's Keychain.** Open Terminal, run this, paste the key when it says `Key:` and press Return. Nothing shows as you paste:

   ```
   printf 'Key: '; read -rs k; echo; security add-generic-password -s explaincast -a openai -U -w "$k"; unset k
   ```

   Don't use `security add-generic-password ... -w` on its own and paste at its prompt: that prompt keeps only the first 128 characters, and OpenAI keys are longer, so the saved key is cut short and OpenAI rejects it.

3. **Check it worked.** This prints `saved` without showing the key:

   ```
   security find-generic-password -s explaincast -a openai >/dev/null && echo saved
   ```

Run step 2 again to replace the key, or remove it with `security delete-generic-password -s explaincast -a openai`.

If you'd rather use an environment variable, add `export OPENAI_API_KEY=sk-...` to your `~/.zshrc` and open a new terminal. When it is set, it is used instead of the Keychain.

Never paste the key into your agent's chat.

## Use

In Claude Code:

```
/explaincast How checkout works
```

In Codex, type `$explaincast How checkout works`. In other agents, ask for it by name: "Use explaincast to make a video of how checkout works."

Say what to explain. The agent picks how to record it, writes the script while the narration is voiced, checks every step in seconds, proves every click in a free dry run, records the take and reviews it. Each video gets a folder in `~/Movies/explaincast/` (set `EXPLAINCAST_DIR` to move it), holding the MP4, its `.srt` and `.vtt` captions and a `transcript.txt` of the script. Captions are not burned in, except in the vertical cut.

To change something, ask the agent. It records again and voices only the lines you changed.

| You want a video of | Flag | What happens |
| --- | --- | --- |
| A website or web app | `--url <url>` | Runs headless, so you can keep using your Mac |
| An idea, architecture, process or planned feature | `--file page.html` | The agent designs scenes for that subject alone, each drawn as the thing it really is, and acts every step out in them, also headless. No two videos share a template |
| A desktop app, terminal or editor | `--app "<name>"` | Experimental. Takes over your real pointer and keyboard, so leave the Mac alone. Needs `brew install cliclick` and Screen Recording and Accessibility permissions |

To choose for yourself, add a flag from these tables, as in `/explaincast How checkout works --url http://localhost:3000 --for client`. In Claude Code, if another skill is also called `explaincast`, use the full name, `/explaincast:explaincast`.

Pick who it is for with `--for`:

| `--for` | Title cards | Music | Extras |
| --- | --- | --- | --- |
| `public` (default) | Yes | Yes | Chapter list, thumbnail, `youtube.txt` |
| `client` | Yes | No | Chapter list |
| `me` | No | No | Tighter pacing |

Ask for a vertical video, a Short, a Reel or a TikTok (or add `--vertical`), and you also get `<slug>-vertical.mp4` at 1080×1920. It is made from the same take as the landscape video: the title at the top, a square of the window that follows the pointer and the zooms, and big captions with the spoken word lit, all kept clear of the areas the apps cover with their own buttons.

Every video, client ones included, uses explaincast's own look by default: a warm canvas and a serif title. That is fine for client work as it is. To use a client's brand instead, add a `look` to `.explaincast.json` at the project's root (or to one video's `video.json`):

```json
{
  "for": "client",
  "look": { "canvas": "#0e2a3c", "ink": "#ffffff", "font": "brand/Sans-Bold.woff2", "logo": "brand/logo.svg" }
}
```

`canvas` and `ink` set the cards' background and words, `font` takes a font file or the name of an installed font, and `logo` goes on the closing card. Every field is optional, so you can change only the colours. The full list is in [reference/beats.md](skills/explaincast/reference/beats.md).

## Good to know

- **The cloud voice sends your narration to OpenAI or Google**, for speech, and to OpenAI for transcription when you have an OpenAI key, on your own keys. Check before narrating anything confidential with it. The local voice sends nothing, and the recording stays on your Mac with either.
- **Nothing is blurred.** The checks flag your own account details, email addresses and any terms you list in `hide`, but they know no other names. For client work, record demo or staging data, or have a web video answer the app's requests with saved data (`mock` in [reference/beats.md](skills/explaincast/reference/beats.md)).
- **Music:** public videos use "Vastness" by Andrew Ev from [Mixkit](https://mixkit.co/license/#musicFree), free for use in videos. Mixkit's terms forbid redistributing the file, so it isn't in this repo: the first public video downloads it. Set `"music": false` in `video.json` to go without.

## Development

```
node --test test/*.test.js
```

Every `video.json` field and beat call is in [reference/beats.md](skills/explaincast/reference/beats.md), and the idea-page kit in [reference/idea-pages.md](skills/explaincast/reference/idea-pages.md).

## License

[MIT](LICENSE)
