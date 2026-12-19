import { promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { ffmpegBin, run, tail } from './exec';
import { probeAudioStreamCount } from './probe';

const RATE = 4000; // Hz. Plenty to see a copy of the sound arriving late.

export interface Echo {
  /** The copy arrives this many milliseconds after the original. */
  lagMs: number;
  /** 0..1. Around 0.5 means a copy as loud as the original. */
  strength: number;
  /** In how many of the checked stretches of audio it showed up. */
  windows: number;
  of: number;
}

export interface AudioDiagnosis {
  tracks: number;
  /** Track 1 and track 2 hold exactly the same sound (so the mic is not on its own track). */
  identicalTracks: boolean;
  echo?: Echo;
  /** Plain-language findings. Empty = nothing wrong found. */
  problems: string[];
  fixes: string[];
}

async function decode(file: string, track: number, seconds: number): Promise<Float32Array> {
  const tmp = path.join(os.tmpdir(), `vp-diag-${process.pid}-${track}-${Date.now()}.raw`);
  try {
    const r = await run(ffmpegBin(), ['-hide_banner', '-nostats', '-loglevel', 'error', '-y', '-i', file, '-map', `0:a:${track}`, '-t', String(seconds), '-ac', '1', '-ar', String(RATE), '-f', 'f32le', tmp]);
    if (r.code !== 0) throw new Error(`ffmpeg could not read audio track ${track}: ${tail(r.stderr)}`);
    const buf = await fs.readFile(tmp);
    return new Float32Array(buf.buffer, buf.byteOffset, Math.floor(buf.byteLength / 4));
  } finally {
    await fs.rm(tmp, { force: true });
  }
}

/** Normalised correlation of x with itself shifted by lag samples. */
function corrAt(x: Float64Array, lag: number): number {
  let num = 0;
  let e1 = 0;
  let e2 = 0;
  for (let i = lag; i < x.length; i++) {
    num += x[i] * x[i - lag];
    e1 += x[i] * x[i];
    e2 += x[i - lag] * x[i - lag];
  }
  return e1 > 0 && e2 > 0 ? num / Math.sqrt(e1 * e2) : 0;
}

function prepare(seg: Float32Array): Float64Array {
  const out = new Float64Array(seg.length);
  let mean = 0;
  for (let i = 0; i < seg.length; i++) mean += seg[i];
  mean /= seg.length || 1;
  // light pre-emphasis so low steady tones do not dominate the comparison
  for (let i = 1; i < seg.length; i++) out[i] = seg[i] - mean - 0.9 * (seg[i - 1] - mean);
  return out;
}

/**
 * Looks for a delayed copy of the sound inside the audio, which is what you get when the same sound is
 * captured twice (for example capture-card audio plus Desktop Audio). A real echo shows up at the same delay
 * in stretch after stretch. Music repeats too, so the delay must be consistent, and a pattern that also
 * repeats at half or a third of the delay is treated as music, not as an echo.
 */
export function findEcho(samples: Float32Array): Echo | undefined {
  const win = 3 * RATE;
  const energies: Array<{ start: number; e: number }> = [];
  for (let s = 0; s + win <= samples.length; s += win) {
    let e = 0;
    for (let i = s; i < s + win; i++) e += samples[i] * samples[i];
    energies.push({ start: s, e });
  }
  const loud = energies.filter((x) => x.e / win > 1e-6).sort((a, b) => b.e - a.e).slice(0, 8);
  if (loud.length < 2) return undefined;

  const minLag = Math.round(0.015 * RATE);
  const maxLag = Math.round(0.5 * RATE);
  const found: Array<{ lag: number; corr: number }> = [];
  for (const w of loud) {
    const x = prepare(samples.subarray(w.start, w.start + win));
    let best = { lag: 0, corr: 0 };
    let prev = corrAt(x, minLag - 1);
    let cur = corrAt(x, minLag);
    for (let lag = minLag; lag < maxLag; lag++) {
      const next = corrAt(x, lag + 1);
      if (cur > prev && cur >= next && cur > best.corr) best = { lag, corr: cur };
      prev = cur;
      cur = next;
    }
    if (best.lag && best.corr >= 0.25) {
      const half = Math.max(corrAt(x, Math.round(best.lag / 2)), corrAt(x, Math.round(best.lag / 3)));
      if (half < 0.6 * best.corr) found.push(best);
    }
  }
  // the delay must agree across stretches (within 1.5 ms)
  const tol = Math.max(2, Math.round(0.0015 * RATE));
  let top: { lag: number; members: typeof found } | undefined;
  for (const f of found) {
    const members = found.filter((g) => Math.abs(g.lag - f.lag) <= tol);
    if (!top || members.length > top.members.length) top = { lag: f.lag, members };
  }
  if (!top || top.members.length < Math.max(2, Math.ceil(loud.length * 0.5))) return undefined;
  const sorted = top.members.map((m) => m.corr).sort((a, b) => a - b);
  const lag = top.members.reduce((a, m) => a + m.lag, 0) / top.members.length;
  return { lagMs: Math.round((lag / RATE) * 10000) / 10, strength: Math.round(sorted[Math.floor(sorted.length / 2)] * 100) / 100, windows: top.members.length, of: loud.length };
}

export function sameSound(a: Float32Array, b: Float32Array): boolean {
  const n = Math.min(a.length, b.length);
  if (n < RATE) return false;
  let maxDiff = 0;
  for (let i = 0; i < n; i++) maxDiff = Math.max(maxDiff, Math.abs(a[i] - b[i]));
  return maxDiff < 1e-4;
}

export async function diagnoseAudio(file: string, seconds = 60): Promise<AudioDiagnosis> {
  const tracks = await probeAudioStreamCount(file);
  const problems: string[] = [];
  const fixes: string[] = [];
  if (tracks === 0) return { tracks, identicalTracks: false, problems: ['This recording has no audio.'], fixes: ['Check that the capture device audio is added in OBS and not muted.'] };

  const t0 = await decode(file, 0, seconds);
  let identicalTracks = false;
  if (tracks >= 2) {
    identicalTracks = sameSound(t0, await decode(file, 1, seconds));
    if (identicalTracks) {
      problems.push('Audio track 1 and track 2 are exactly the same, so your mic is not on its own track.');
      fixes.push('OBS: Audio Mixer > Options > Advanced Audio Properties. Capture device: Track 1 only. Mic: Track 2 only.');
    }
  }
  const echo = findEcho(t0);
  if (echo) {
    problems.push(
      `The sound is doubled: a copy of it arrives ${echo.lagMs} ms later${echo.strength >= 0.4 ? ', nearly as loud as the original' : ''} (seen in ${echo.windows} of ${echo.of} stretches checked). The game sound is probably being captured twice.`,
    );
    fixes.push(
      'OBS: mute or disable "Desktop Audio" while recording (Settings > Audio > Desktop Audio: Disabled).',
      'Windows: Sound settings > Recording > your capture card > Properties > Listen: untick "Listen to this device".',
      'OBS: Advanced Audio Properties > Audio Monitoring: "Monitor Off" for every source (or "Monitor Only" for the capture device if you want to hear it in headphones).',
      'Use headphones so your mic does not pick up the speakers.',
    );
  }
  return { tracks, identicalTracks, echo, problems, fixes };
}
