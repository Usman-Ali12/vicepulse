import { ffmpegBin, run, tail } from './exec';
import { RmsSample } from './types';

export interface RmsOptions {
  /** Which audio stream to analyse (0 = first track). Put the game mix or mic here. */
  audioStream?: number;
  signal?: AbortSignal;
}

/**
 * Loudness per second. Audio is downsampled to 16 kHz mono first, which keeps this cheap on a weak CPU
 * and makes every window exactly one second long.
 */
export async function rmsPerSecond(file: string, opts: RmsOptions = {}): Promise<RmsSample[]> {
  const stream = opts.audioStream ?? 0;
  const r = await run(
    ffmpegBin(),
    [
      '-hide_banner', '-nostats', '-loglevel', 'error',
      '-i', file,
      '-map', `0:a:${stream}`,
      '-af',
      'aresample=16000,aformat=channel_layouts=mono,asetnsamples=n=16000:p=0,' +
        'astats=metadata=1:reset=1,ametadata=print:key=lavfi.astats.Overall.RMS_level:file=-',
      '-f', 'null', '-',
    ],
    { signal: opts.signal },
  );
  if (r.code !== 0) throw new Error(`ffmpeg audio analysis failed: ${tail(r.stderr)}`);
  return parseRms(r.stdout);
}

/** Exported for tests. Parses the `ametadata=print` text output. */
export function parseRms(text: string): RmsSample[] {
  const out: RmsSample[] = [];
  let pts = 0;
  for (const line of text.split(/\r?\n/)) {
    const t = /pts_time:(-?[\d.]+)/.exec(line);
    if (t) {
      pts = parseFloat(t[1]);
      continue;
    }
    const v = /RMS_level=(-?[\d.]+|-?inf|nan)/i.exec(line);
    if (v) {
      const n = parseFloat(v[1]);
      out.push({ timeSec: Math.round((pts + 0.5) * 1000) / 1000, db: Number.isFinite(n) ? n : -90 });
    }
  }
  return out;
}
