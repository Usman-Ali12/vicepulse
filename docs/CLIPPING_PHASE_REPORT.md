# VicePulse: Auto-Clipping Phase Report

**Status:** core module built and tested (v2). Repo wiring (database, queue, dashboard) is still to do.

## What changed in v7: run everything from the dashboard, and the doubled-audio check
- The dashboard can now **auto-clip** a recording, let you **pick a clip by hand** (set start/end, type captions, live layout preview) and **check audio**, with a Jobs panel. Hand-picked clips come out in the same layout: header, border lines, gameplay, captions below.
- **Doubled audio found on a real recording:** audio track 1 and 2 were byte-identical, and a copy of the sound arrived 80.8 ms later at nearly full volume in 8 of 8 stretches checked. That means the game sound was captured twice (usually capture-card audio plus Desktop Audio or "Listen to this device"). `npm run audio-check` finds this and explains the fix. It was tested on echo at two delays, clean noise, steady musical tones, silence, and identical and different tracks. The auto-clip job also warns when it finds the problem.
- Bugs caught by the new tests: asking for 2 clips could return 3, and hand-picked clips were not flagged as hand-picked in the page.
- Typed captions are timed by line length (an estimate). Word-accurate timing still needs a transcript (`--words` or `--transcribe`).
- Tests: 117, including one that loads the real page and clicks through it.
- Not tested: a real browser (the page test uses a simulated one), video playback inside the preview, Windows, Intel QuickSync, and `--transcribe`.

## What changed in v6: real-footage fixes and the dashboard
Found by running a real 100-second GTA 6 recording (calm exploration, no explosions or chases):
- The old detector wanted a spike far above the recording's average loudness. In music-heavy gameplay nothing ever does, so it returned zero clips. It now also looks for **jumps against the seconds around it** (+6 dB over the surrounding 15 s). On that recording it found 3 moments.
- If there are fewer than 3 clear highlights it fills up with weaker guesses labelled **low confidence** (`--min-clips 0` turns this off).
- OBS finding: both audio tracks had identical loudness, so the mic and game sound were still mixed on both tracks. Fix in OBS: Audio Mixer -> Options -> Advanced Audio Properties, game source on Track 1 only, mic on Track 2 only.
- **Dashboard** (`npm run dashboard`): review clips, approve/reject, and a phone **Mark moment** button. Binds to this computer only unless you pass `--lan`, then it needs the access code in the link. Writes the taps to `live-markers.json`, and `--live-markers` turns them into clips.
- Stacked layout hook text is larger.
- Tests: 90.

## What changed in v5: the "stacked" Reels layout (now the default)
Matches the sketch: channel header on top, 16:9 gameplay at full width in the middle between two pink divider lines, captions in the space below.
- Header text is `brand.title` ("GTA 6 URDU ZONE") with `@GTAURDUZONE` under it. Change both in `DEFAULT_BRAND` (`branding/types.ts`).
- The header gives way to the hook for the first ~3 s and to the follow card for the last ~2.6 s, then comes back.
- Long hooks shrink to two lines so they never run into the gameplay.
- Other layouts still available: `--layout blur-fit` and `--layout fill`.
- Tests: 71. One test compares the gameplay area of the finished clip against the source picture to make sure nothing covers or distorts it.

### OBS setup for this
- Record normal 16:9 gameplay in OBS (1920x1080, or 1280x720 if the laptop struggles). Do NOT build the vertical layout inside OBS. VicePulse builds it, so the same recording also works for YouTube 16:9.
- If the "Image" source in your scene is an overlay, hide it while recording, otherwise the overlay appears twice.
- Audio: in the mixer's Advanced Audio Properties put the capture device's game audio on Track 1 only and your mic on Track 2 only. Turn Desktop Audio off if it only duplicates the game sound. In Settings -> Output -> Recording tick Tracks 1 and 2, format MKV.
- Then run the tool with `--mic 1`.

## What changed in v4: captions and GTAURDUZONE branding
Every clip is now rendered as a finished 1080x1920 (9:16) video that works on TikTok, Instagram Reels, YouTube Shorts and Facebook Reels, with:
- **Word-by-word captions.** 2 to 3 words per line, the spoken word lit yellow, pop-in on each new line, black outline. Urdu (Noto Naskh Arabic, or Nastaliq with `--urdu-font nastaliq`), English (Anton) and mixed lines, laid out right to left.
- **Hook line** for the first ~3 seconds (rotating presets in `HOOK_PRESETS`, or `--hook "text"`).
- **@GTAURDUZONE watermark** (or your PNG logo with `--logo`), **progress bar** along the top, and an **end card** ("follow" line in Urdu + the handle) in the last 2.6 seconds.
- **Layouts:** `stacked` (default, see v5), `blur-fit` (whole 16:9 picture over a blurred background) and `fill` (crops to fill the screen, `--crop-x` picks the side).
- **Audio** evened out to about -14 LUFS. Video forced to 30 fps. Thumbnail taken from the finished clip.
- `--srt` also writes a subtitle file per clip. `--no-brand` gives plain clips.
- Text is placed clear of the usual app interface areas. The zones are approximate, so check one clip on each app.

Where the word timings come from: a Whisper-style JSON (`--words file.json`, words or segments), or `--transcribe` (OpenAI API, needs `OPENAI_API_KEY`, paid). **Read the captions before you post.** Urdu speech recognition makes spelling mistakes, and you can correct the JSON and re-render.

Fix worth knowing about: the subtitle renderer (libass) put Urdu words in the wrong order when only some words changed colour. Each word is now kept as its own run (neighbouring words differ by one invisible unit of blue). Do not "simplify" this in `compose.ts` or the order breaks again. Also, letter spacing breaks Urdu letter joining, so the styles use none.

Tested: tests pass (see the count in v5), plus frames rendered and inspected for all layouts, both Urdu fonts, mixed English/Urdu lines, the hook, watermark, progress bar and end card.
Not tested: `--transcribe` (no API key here), QuickSync on your UHD 620, Windows paths (the subtitle file and fonts are handled through a temp working folder to avoid `C:\` problems in the filter), and the look on real GTA 6 footage.

Try it:
```
npx tsx packages/media-engine/scripts/clip-cli.ts "D:/Vicepulse/rec.mkv" --mic 1 --words rec.words.json --srt
```
Fonts are in `packages/media-engine/assets/fonts` (SIL Open Font License). Keep that folder with the code.

## What changed in v3
- `publishing/compliance.ts`: pre-publish checks. Blocks earning from GTA footage (publisher rule), spoilers, bad titles; warns on licensed music, no original commentary, repeated templates.
- `publishing/scheduler.ts`: upload plan in Karachi time (daily cap, minimum gap).
- `learning/weights.ts`: learn score weights and best posting hours from real results.
- `MONEY_PLAN.md`: what the current YouTube and Rockstar rules mean for earning. Read this first.
- Tests: 41 (was 24).

## What changed in v2
- **Mic track:** `micStream` option. Loud moments on your mic track count as your reactions ('speech' signal). Record the game and mic on separate OBS tracks.
- **Whisper transcripts:** `transcript` option. Reaction words (English, Roman Urdu, Urdu script), exclamations and fast talking become 'speech' signals. Edit `DEFAULT_REACTION_WORDS` to the words you actually say.
- **Tuning tools:** `--debug` prints what counted as "loud" for each track and writes `loudness.csv`; `--z` changes the loudness threshold from the command line.
- **Safer:** a missing audio track gives a warning in the result instead of a crash.
- Tests: 24 (was 13), including a two-track recording.

## What it does
Takes one long OBS recording and returns a few ranked highlight clips, cut as 9:16 Shorts (or 16:9), with thumbnails. Nothing is published. Clips go to the approval queue first.

Flow: OBS recording -> `clip-detect` job -> candidate clips -> approval -> Urdu script / voice / subtitles.

## How a moment gets picked
| Signal | How | Weight |
|---|---|---|
| Your marker | hotkey / dashboard button during play, saved as `<recording>.markers.json` | 3 |
| Loud peak | per-second loudness, median/MAD z-score, local maximum | 2 |
| Scene change | frames sampled at 2 fps, 320 px wide | 0.4 |
| Speech | loud moments on your mic track, plus reaction words from a Whisper transcript | 1 |

- Scene changes alone never create a clip (they only add score to a loud or marked moment). Change with `requireStrongSignal: false`.
- Signals within 8 s form one moment. Window = 6 s before, 4 s after, kept between 12 and 45 s.
- Clips that overlap more than 20% are dropped. Top 5 are kept.

## Files
```
packages/media-engine/src/clipping/   types, exec, probe, audio-peaks, scene-changes,
                                      markers, transcript-signals, detect, render, pipeline, index
packages/media-engine/src/clipping/__tests__/clipping.test.ts
packages/media-engine/src/branding/      captions, ASS builder, layout, fonts, transcription (+ tests)
packages/media-engine/assets/fonts/      Anton, Noto Naskh Arabic, Noto Nastaliq Urdu
packages/media-engine/src/publishing/    compliance, scheduler (+ tests)
packages/media-engine/src/learning/      weights: learn from real views (+ tests)
packages/media-engine/scripts/clip-cli.ts      try it on one recording
integration/api/clip.entity.ts                 TypeORM entity (template)
integration/worker/clip-detect.processor.ts    BullMQ processor (template)
integration/worker/obs-markers.snippet.ts      add-marker method for ObsService (template)
```

## Try it (no database needed)
```
npx tsx packages/media-engine/scripts/clip-cli.ts "D:/Vicepulse/your-recording.mkv" --max 5
```
Needs `ffmpeg` and `ffprobe` on PATH, or set `FFMPEG_PATH` and `FFPROBE_PATH`.
Add `--no-render` to only list candidates, or `--horizontal` for 16:9.

With a mic on track 2 and a Whisper transcript, and tuning output:
```
npx tsx packages/media-engine/scripts/clip-cli.ts "D:/Vicepulse/rec.mkv" --mic 1 --transcript rec.json --debug --no-render
```
`--debug` shows e.g. "game track: normal -37 dB, a peak must reach -32 dB" and saves `loudness.csv`. Chart it in Excel: if real highlights sit below the line, lower `--z`; if you get too many clips, raise it.

## Tested
- 24 tests pass: parsers, scoring rules, clamping, overlap, marker moments, scene-only rule, transcript reactions, two-track (game + mic) recording, missing-track warning.
- End to end on a synthetic 60 s recording (3 loud + flashing moments): all 3 found; marker-only moment found; render checked with ffprobe (1080x1920, audio present, thumbnail made); CLI run works.
- Type-check passes (TypeScript, strict).

## Not tested yet
- **Real gameplay.** Thresholds (`audioZThreshold` 2.5, `sceneThreshold` 0.35) are starting values. Tune on 2 or 3 real recordings.
- **Intel QuickSync** (`h264_qsv`) on your UHD 620. `encoder: 'auto'` tries it and falls back to libx264 if it fails. The fallback is tested, QuickSync itself is not.
- **The three integration templates.** They are not compiled against your repo. Package names and imports need adjusting.
- Windows paths with spaces / OneDrive: commands use argument arrays (no shell), which should be safe, but check once.

## Performance notes (i3-8145U, 8 GB)
- Analysis steps run one after another, renders one at a time, queue concurrency 1.
- Don't run it while recording or gaming.
- Audio analysis downsamples to 16 kHz mono. Scene analysis samples 2 fps at 320 px.

## Next steps
1. Run the CLI on a real OBS recording with `--debug` and tune the thresholds.
2. Copy the module into `packages/media-engine`, add `ClipEntity` + migration.
3. Add the `clip-detect` queue and processor, and call it from the OBS "recording stopped" handler.
4. Dashboard page: list clips with thumbnail, score, reasons, approve / reject.
5. Feed approved clips into the Urdu script / TTS / subtitle stage.
