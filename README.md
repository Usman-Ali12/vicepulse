# VicePulse

Turns a gameplay recording into ready-to-post vertical clips: finds the highlights, adds word-by-word Urdu/English captions, a hook line, and the GTAURDUZONE header, progress bar and follow card.

## Set up (once)
1. Install Node.js 20.6 or newer, Git, and FFmpeg (`ffmpeg -version` must work in a new terminal).
   Windows: `winget install OpenJS.NodeJS.LTS Git.Git Gyan.FFmpeg`
2. In this folder: `npm install`
3. Check everything works: `npm run check` (type-check + all tests; it makes and renders real test videos, so allow a few minutes). `npm run test:quick` skips the slowest tests.

**If it says "ffmpeg was not found":** FFmpeg is installed but your terminal can't see it yet. Close ALL terminals and VS Code, open a new terminal, and run `ffmpeg -version`. If that still fails, set `FFMPEG_PATH` and `FFPROBE_PATH` to the full paths of `ffmpeg.exe` and `ffprobe.exe`.

## Make clips
```
npm run clip -- "D:/Vicepulse/rec.mkv" --mic 1 --words rec.words.json --srt
```
Useful options: `--live-markers file`, `--min-clips 3`, `--no-render` (only list the highlights), `--debug` (shows how loud counts, writes loudness.csv),
`--hook "text"`, `--layout stacked|blur-fit|fill`, `--urdu-font naskh|nastaliq`, `--no-brand`, `--max 5`.
All options are listed at the top of `packages/media-engine/scripts/clip-cli.ts`.

## AI picking and free captions (optional)
Copy `.env.example` to `.env`, add a free `GEMINI_API_KEY` (aistudio.google.com) and `GROQ_API_KEY` (console.groq.com), then:
```
npm run clip -- "D:/Vicepulse/rec.mkv" --mic 1 --ai --tight --transcribe
```
The same options appear as tick boxes in the dashboard. Free tiers have request limits, and Google may use free-tier uploads to improve its products. If the AI call fails you get the normal clips.

## The dashboard (do everything from one page)
```
npm run dashboard -- --root "D:/Vicepulse/recordings"
```
Open http://localhost:4173. Keep your OBS recordings (.mkv or .mp4) in that folder.

- **Recordings tab, Auto-clip:** one click finds the highlights and renders them with the header, border lines, gameplay in the middle and captions below. Set how many clips, whether your mic is on audio track 2, the layout and an opening line above the list.
- **Recordings tab, Pick by hand:** scrub the video, press **Set start here** / **Set end here** (or type the seconds), type your captions (one line each, Urdu or English), and press **Make clip**. The little phone preview shows the layout while you work.
- **Recordings tab, Check audio:** finds doubled sound and a mic that is not on its own track, and tells you what to change in OBS.
- **Clips tab:** review every clip with a video preview, **Approve** / **Reject**, and the file path to copy. Auto clips marked "low confidence" are best guesses, so check them. Clips you made by hand are kept when you run Auto-clip again.
- Jobs run one at a time (the laptop cannot render two clips at once). The Jobs panel shows progress and any error in plain words.
- The dashboard makes a hidden `.previews` folder (browsers cannot play .mkv, so it keeps a playable copy) and puts clips in `clips/<recording name>/`. Both are safe to delete.
- It only listens on this computer. Add `--lan` to open it from your phone; then it needs the access code in the link it prints, and anyone with that link can see your clips until you press Ctrl+C.

**Mark moments from your phone while you play:** run with `--lan`, open the "Mark-moment" link it prints on your phone (same Wi-Fi) and tap the big button when something good happens. Your taps are saved in `live-markers.json` and used the next time you press Auto-clip, matched by clock time (the recording's file name has its start time). Marked moments are always included.

## If the audio sounds doubled
```
npm run audio-check -- "D:/Vicepulse/recordings/your recording.mkv"
```
It tells you in plain words if the same sound was recorded twice, or if audio track 1 and 2 are identical. Usual fix: in OBS mute or disable Desktop Audio while recording, untick "Listen to this device" for the capture card in Windows Sound settings, set Audio Monitoring to Monitor Off, put the game on Track 1 and your mic on Track 2. Record 15 seconds, run the check again, and it should say no problems.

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
| Audio problem checks | `clipping/audio-diagnose.ts` |
| The dashboard (server, jobs, page) | `dashboard/server.ts`, `dashboard/jobs.ts`, `dashboard/page.ts` |

After any change run `npm run check`. If a test fails, it tells you what broke.

## Rules for this repo
- Never commit recordings, rendered clips or API keys (`.gitignore` blocks the common ones).
- Do not "simplify" the one-unit colour nudge in `branding/compose.ts` or Urdu words come out in the wrong order.
- Keep the `packages/media-engine/assets/fonts` folder with the code.

## Docs
`docs/CLIPPING_PHASE_REPORT.md` (what was built and tested) and `docs/MONEY_PLAN.md` (what the platform and publisher rules mean for earning).
`integration/` holds templates for the database table, queue job and OBS marker button. They are not compiled against any app yet.
