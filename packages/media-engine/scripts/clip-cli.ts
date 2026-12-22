/**
 * Try the auto-clipping on one recording, no database or queue needed.
 *
 *   npx tsx packages/media-engine/scripts/clip-cli.ts "D:/Vicepulse/2026-12-14.mkv" --max 5
 *
 * Options:
 *   --out <dir>       where clips go (default: <recording folder>/clips)
 *   --max <n>         most clips to keep (default 5)
 *   --track <n>       audio track with the game sound, 0 = first (default 0)
 *   --mic <n>         audio track with your mic; loud moments there count as reactions
 *   --transcript <f>  Whisper verbose_json file (or a plain array of {start,end,text}); reaction words count
 *   --live-markers <f> the live-markers.json your phone "Mark moment" button wrote (see npm run dashboard)
 *   --min-clips <n>   fill up to n clips with weaker guesses (labelled low confidence) if few clear highlights exist (default 3)
 *   --debug           print loudness stats and write loudness.csv next to clips.json, for tuning
 *   --z <n>           how far above normal a loud moment must be (default 2.5, lower = more clips)
 *   --horizontal      keep 16:9 instead of 9:16
 *   --encoder <e>     auto | h264_qsv | libx264 (default auto)
 *   --ai              a free Gemini model watches the candidates, picks the best and writes hooks (needs GEMINI_API_KEY)
 *   --tight           start 2 s before the action instead of 6 s, so Shorts open faster
 *   --no-render       only print the candidates, don't cut anything
 *
 * Captions and branding (default brand is GTAURDUZONE):
 *   --words <f>       word timings JSON for captions (Whisper verbose_json with words, or segments)
 *   --transcribe      get word timings automatically per clip with Groq (GROQ_API_KEY, free tier) or OpenAI (OPENAI_API_KEY, paid)
 *   --lang <code>     language for --transcribe, default ur
 *   --hook <text>     opening line for every clip (default: rotating presets)
 *   --layout <m>      stacked (default: header on top, gameplay in the middle, captions below)
 *                     | blur-fit (whole picture over blurred background) | fill (crop to fill)
 *   --crop-x <0..1>   for fill: 0 = left, 0.5 = centre, 1 = right
 *   --urdu-font <f>   naskh (default, easy to read) | nastaliq (calligraphic)
 *   --handle <@name>  channel handle shown on screen
 *   --logo <png>      logo image instead of the text watermark
 *   --no-brand        plain clips, no captions or overlays
 *   --srt             also write an .srt subtitle file per clip
 */
import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import { analyzeRecording, fromWhisperSegments, renderCandidates } from '../src/clipping';
import { FFMPEG_HELP, ffmpegProblem } from '../src/clipping/exec';
import { chunkWords, DEFAULT_BRAND, parseWhisperJson, toSrt, transcribeRange } from '../src/branding';
import type { WordTiming } from '../src/branding';
import { loadEnv } from '../src/ai/env';
import { judgeCandidates } from '../src/ai/judge';
import { transcribeKey } from '../src/branding/transcribe';

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}
const flag = (name: string) => process.argv.includes(`--${name}`);

async function main() {
  loadEnv();
  const file = process.argv[2];
  if (!file || file.startsWith('--')) {
    console.error('Usage: clip-cli.ts <recording> [--out dir] [--max n] [--track n] [--mic n] [--transcript file] [--debug] [--z n] [--horizontal] [--encoder auto|h264_qsv|libx264] [--no-render]');
    process.exit(1);
  }
  const problem = await ffmpegProblem();
  if (problem) {
    console.error(`${problem}\n\n${FFMPEG_HELP}`);
    process.exit(1);
  }
  const outDir = arg('out') ?? path.join(path.dirname(file), 'clips');
  const t0 = Date.now();

  let words: WordTiming[] = [];
  if (arg('words')) words = parseWhisperJson(JSON.parse(await fs.readFile(arg('words')!, 'utf8')));

  let transcript: ReturnType<typeof fromWhisperSegments> | undefined;
  if (arg('transcript')) {
    const raw = JSON.parse(await fs.readFile(arg('transcript')!, 'utf8'));
    transcript = fromWhisperSegments(Array.isArray(raw) ? raw : raw.segments ?? []);
  }

  console.log('Analysing...');
  const result = await analyzeRecording(file, {
    // with --ai, give the judge twice as many to choose from
    maxClips: Number(arg('max') ?? 5) * (flag('ai') ? 2 : 1),
    ...(flag('tight') ? { preRollSec: 2, postRollSec: 10 } : {}),
    audioStream: Number(arg('track') ?? 0),
    micStream: arg('mic') !== undefined ? Number(arg('mic')) : undefined,
    transcript,
    liveMarkersFile: arg('live-markers'),
    ...(arg('min-clips') !== undefined ? { minClips: Number(arg('min-clips')) } : {}),
    includeSeries: flag('debug'),
    ...(arg('z') !== undefined ? { audioZThreshold: Number(arg('z')) } : {}),
  });
  if (flag('ai')) {
    const key = process.env.GEMINI_API_KEY;
    if (!key) throw new Error('--ai needs GEMINI_API_KEY (free from aistudio.google.com) in .env');
    const judged = await judgeCandidates(file, result.candidates, Number(arg('max') ?? 5), {
      apiKey: key,
      model: process.env.GEMINI_MODEL || undefined,
      audioStream: Number(arg('track') ?? 0),
      onProgress: (d, t) => console.log(`  AI checked ${d}/${t}`),
    });
    result.candidates = judged.candidates;
    result.warnings.push(...judged.warnings);
  }
  for (const w of result.warnings) console.warn(`  warning: ${w}`);
  if (flag('debug')) {
    for (const [name, st] of Object.entries(result.audioStats)) {
      console.log(`  ${name} track: normal ${st.medianDb} dB, spread ${st.sigmaDb} dB, a peak must reach ${st.thresholdDb} dB`);
    }
  }
  console.log(`Recording length ${result.durationSec.toFixed(1)} s, ${result.signals.length} signals, ${result.candidates.length} candidate clips (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
  for (const c of result.candidates) {
    console.log(`  #${c.rank}  ${c.startSec.toFixed(1)}s - ${c.endSec.toFixed(1)}s  score ${c.score}  [${c.kinds.join(', ')}]${c.confidence === 'low' ? '  (low confidence, check it)' : ''}${c.ai ? `\n      AI ${c.ai.score}/10: ${c.ai.reason}\n      title: ${c.ai.title}` : ''}`);
  }

  let rendered: Awaited<ReturnType<typeof renderCandidates>> = [];
  if (!flag('no-render') && result.candidates.length) {
    if (flag('transcribe')) {
      const key = transcribeKey();
      if (!key) throw new Error('--transcribe needs GROQ_API_KEY (free tier) or OPENAI_API_KEY in .env');
      for (const c of result.candidates) {
        console.log(`  transcribing clip #${c.rank}...`);
        words.push(...(await transcribeRange(file, c.startSec, c.endSec, { ...key, language: arg('lang') ?? 'ur' })));
      }
    }
    const brand = flag('no-brand')
      ? (false as const)
      : { ...DEFAULT_BRAND, ...(arg('handle') ? { handle: arg('handle')!, name: arg('handle')!.replace(/^@/, '') } : {}), ...(arg('logo') ? { logoPath: arg('logo')! } : {}) };
    rendered = await renderCandidates(
      file,
      result.candidates,
      {
        outDir,
        vertical: !flag('horizontal'),
        encoder: (arg('encoder') as any) ?? 'auto',
        audioStream: Number(arg('track') ?? 0),
        brand,
        words,
        hook: arg('hook'),
        layout: (arg('layout') as any) ?? 'stacked',
        cropX: arg('crop-x') !== undefined ? Number(arg('crop-x')) : undefined,
        urduFont: (arg('urdu-font') as any) ?? 'naskh',
      },
      async (done, total, r) => {
        console.log(`  rendered ${done}/${total}: ${r.file} (${r.encoderUsed})`);
        if (flag('srt')) {
          const c = r.candidate;
          const rel = words
            .filter((w) => w.endSec > c.startSec && w.startSec < c.endSec)
            .map((w) => ({ ...w, startSec: Math.max(0, w.startSec - c.startSec), endSec: w.endSec - c.startSec }));
          await fs.writeFile(r.file.replace(/\.mp4$/, '.srt'), toSrt(chunkWords(rel)), 'utf8');
        }
      },
    );
  }

  await fs.mkdir(outDir, { recursive: true });
  const { series, ...summary } = result;
  await fs.writeFile(path.join(outDir, 'clips.json'), JSON.stringify({ recording: file, ...summary, rendered }, null, 2));
  if (series) {
    const secs = new Set<number>([...(series.game ?? []), ...(series.mic ?? [])].map((x) => x.timeSec));
    const at = (arr: typeof series.game, t: number) => arr?.find((x) => x.timeSec === t)?.db ?? '';
    const rows = ['time_sec,game_db,mic_db', ...[...secs].sort((a, b) => a - b).map((t) => `${t},${at(series.game, t)},${at(series.mic, t)}`)];
    await fs.writeFile(path.join(outDir, 'loudness.csv'), rows.join('\n'));
    console.log(`Loudness per second saved to ${path.join(outDir, 'loudness.csv')} (open in Excel and chart it)`);
  }
  console.log(`Done. Details in ${path.join(outDir, 'clips.json')}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
