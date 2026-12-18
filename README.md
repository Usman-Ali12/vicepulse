# VicePulse

Turns a gameplay recording into ready-to-post vertical clips: finds the highlights, adds word-by-word Urdu/English captions, a hook line, and the GTAURDUZONE header, progress bar and follow card.

## Set up (once)
1. Install Node.js 20.6 or newer, Git, and FFmpeg (`ffmpeg -version` must work in a new terminal).
   Windows: `winget install OpenJS.NodeJS.LTS Git.Git Gyan.FFmpeg`
2. In this folder: `npm install`
3. Check everything works: `npm run check` (type-check + 71 tests, takes about a minute)

## Make clips
```
npm run clip -- "D:/Vicepulse/rec.mkv" --mic 1 --words rec.words.json --srt
```
Useful options: `--no-render` (only list the highlights), `--debug` (shows how loud counts, writes loudness.csv),
`--hook "text"`, `--layout stacked|blur-fit|fill`, `--urdu-font naskh|nastaliq`, `--no-brand`, `--max 5`.
All options are listed at the top of `packages/media-engine/scripts/clip-cli.ts`.

## Where to change things
| I want to change... | Edit |
|---|---|
| Channel name, header title, colours, "follow" line | `packages/media-engine/src/branding/types.ts` (`DEFAULT_BRAND`) |
| Opening hook lines | same file (`HOOK_PRESETS`) |
| Where header / gameplay / captions sit | `branding/layout.ts` |
| Caption look (size, outline, highlight) and the overlays | `branding/compose.ts` |
| How many words per caption line | `branding/captions.ts` (`DEFAULT_CHUNK`) |
| Words that count as a reaction (Urdu, Roman Urdu, English) | `clipping/transcript-signals.ts` (`DEFAULT_REACTION_WORDS`) |
| What counts as a highlight (loudness, weights, clip length) | `clipping/types.ts` (`DEFAULT_DETECT_OPTIONS`) |
| Video quality, 30 fps, loudness target | `clipping/render.ts` |
| Publisher rules for games, pre-publish checks | `publishing/compliance.ts` |
| Upload times | `publishing/scheduler.ts` |

After any change run `npm run check`. If a test fails, it tells you what broke.

## Rules for this repo
- Never commit recordings, rendered clips or API keys (`.gitignore` blocks the common ones).
- Do not "simplify" the one-unit colour nudge in `branding/compose.ts` or Urdu words come out in the wrong order.
- Keep the `packages/media-engine/assets/fonts` folder with the code.

## Docs
`docs/CLIPPING_PHASE_REPORT.md` (what was built and tested) and `docs/MONEY_PLAN.md` (what the platform and publisher rules mean for earning).
`integration/` holds templates for the database table, queue job and OBS marker button. They are not compiled against any app yet.
