import { ffmpegBin, run, tail } from './exec';

export interface SceneOptions {
  /** 0..1, higher = only big visual changes. */
  threshold?: number;
  /** Frames per second to look at. 2 is plenty and keeps CPU use low. */
  sampleFps?: number;
  scaleWidth?: number;
  signal?: AbortSignal;
}

/** Times (seconds) where the picture changes a lot, e.g. explosions, cuts, screen flashes. */
export async function sceneChanges(file: string, opts: SceneOptions = {}): Promise<number[]> {
  const threshold = opts.threshold ?? 0.35;
  const fps = opts.sampleFps ?? 2;
  const width = opts.scaleWidth ?? 320;
  const r = await run(
    ffmpegBin(),
    [
      '-hide_banner', '-nostats',
      '-i', file,
      '-map', '0:v:0', '-an',
      '-vf', `fps=${fps},scale=${width}:-2,select='gt(scene,${threshold})',showinfo`,
      '-f', 'null', '-',
    ],
    { signal: opts.signal },
  );
  if (r.code !== 0) throw new Error(`ffmpeg scene analysis failed: ${tail(r.stderr)}`);
  return parseSceneTimes(r.stderr);
}

/** Exported for tests. Parses the `showinfo` lines. */
export function parseSceneTimes(stderr: string): number[] {
  const times: number[] = [];
  for (const line of stderr.split(/\r?\n/)) {
    if (!line.includes('Parsed_showinfo')) continue;
    const m = /pts_time:([\d.]+)/.exec(line);
    if (m) times.push(parseFloat(m[1]));
  }
  return times;
}
