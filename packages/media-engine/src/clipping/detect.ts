import { ClipCandidate, DEFAULT_DETECT_OPTIONS, DetectOptions, RmsSample, Signal, SignalKind } from './types';

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));
const round2 = (n: number) => Math.round(n * 100) / 100;

function median(values: number[]): number {
  if (!values.length) return 0;
  const s = [...values].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export interface LoudnessStats {
  medianDb: number;
  sigmaDb: number;
  /** Loudness (dBFS) a second must reach to count as a peak. */
  thresholdDb: number;
}

/** Median/MAD based, so long quiet or long loud stretches of gameplay don't skew what counts as a peak. */
export function loudnessStats(samples: RmsSample[], partial: Partial<DetectOptions> = {}): LoudnessStats {
  const o = { ...DEFAULT_DETECT_OPTIONS, ...partial };
  const dbs = samples.map((s) => s.db);
  const med = median(dbs);
  const mad = median(dbs.map((d) => Math.abs(d - med)));
  const sigma = Math.max(1.4826 * mad, o.minSigmaDb);
  return {
    medianDb: round2(med),
    sigmaDb: round2(sigma),
    thresholdDb: round2(Math.max(med + o.audioZThreshold * sigma, o.minPeakDb)),
  };
}

/**
 * Turns per-second loudness into "this was unusually loud" signals.
 * Pass kind 'speech' when the samples come from your mic track (a reaction), 'audio' for game sound.
 */
export function audioPeakSignals(
  samples: RmsSample[],
  partial: Partial<DetectOptions> = {},
  kind: 'audio' | 'speech' = 'audio',
): Signal[] {
  const o = { ...DEFAULT_DETECT_OPTIONS, ...partial };
  if (samples.length < 5) return [];
  const { medianDb: med, sigmaDb: sigma } = loudnessStats(samples, partial);
  const r = o.peakNeighborhood;
  const out: Signal[] = [];

  for (let i = 0; i < samples.length; i++) {
    const db = samples[i].db;
    if (db < o.minPeakDb) continue;
    const z = (db - med) / sigma;
    if (z < o.audioZThreshold) continue;

    // must be the loudest nearby; on a flat top the earliest sample wins
    let isPeak = true;
    for (let j = Math.max(0, i - r); j <= Math.min(samples.length - 1, i + r); j++) {
      if (samples[j].db > db || (samples[j].db === db && j < i)) {
        isPeak = false;
        break;
      }
    }
    if (isPeak) out.push({ kind, timeSec: samples[i].timeSec, strength: clamp01(z / 6) });
  }
  return out;
}

/** Median of the samples within +/- windowSec of index i, not counting i itself. */
function localMedian(db: number[], i: number, windowSec: number): number {
  const w: number[] = [];
  for (let j = Math.max(0, i - windowSec); j <= Math.min(db.length - 1, i + windowSec); j++) if (j !== i) w.push(db[j]);
  return median(w);
}

/**
 * Moments that are clearly louder than the seconds around them. This catches action in recordings where the
 * overall loudness moves around a lot (music, ambience), where "far above the whole recording's average" never happens.
 * thresholdDb below the normal jumpDb gives weaker hints, which are marked weak.
 */
export function localJumpSignals(
  samples: RmsSample[],
  partial: Partial<DetectOptions> = {},
  kind: 'audio' | 'speech' = 'audio',
  thresholdDb?: number,
): Signal[] {
  const o = { ...DEFAULT_DETECT_OPTIONS, ...partial };
  const threshold = thresholdDb ?? o.jumpDb;
  if (samples.length < 5) return [];
  const db = samples.map((s) => s.db);
  const jumps = db.map((v, i) => v - localMedian(db, i, o.baselineSec));
  const r = o.peakNeighborhood;
  const out: Signal[] = [];
  for (let i = 0; i < samples.length; i++) {
    if (db[i] < o.minPeakDb || jumps[i] < threshold) continue;
    let isPeak = true;
    for (let j = Math.max(0, i - r); j <= Math.min(samples.length - 1, i + r); j++) {
      if (jumps[j] > jumps[i] || (jumps[j] === jumps[i] && j < i)) {
        isPeak = false;
        break;
      }
    }
    if (!isPeak) continue;
    const weak = jumps[i] < o.jumpDb;
    out.push({ kind, timeSec: samples[i].timeSec, strength: clamp01(jumps[i] / 14) * (weak ? 0.5 : 1), ...(weak ? { weak: true } : {}) });
  }
  return out;
}

/** Loud spikes against the whole recording plus loud jumps against the surroundings, with near-duplicates merged. */
export function audioSignals(samples: RmsSample[], partial: Partial<DetectOptions> = {}, kind: 'audio' | 'speech' = 'audio', thresholdDb?: number): Signal[] {
  const all = [...audioPeakSignals(samples, partial, kind), ...localJumpSignals(samples, partial, kind, thresholdDb)].sort((a, b) => a.timeSec - b.timeSec);
  const out: Signal[] = [];
  for (const s of all) {
    const last = out[out.length - 1];
    if (last && s.timeSec - last.timeSec <= 2) {
      if (s.strength > last.strength) out[out.length - 1] = { ...s, weak: s.weak && last.weak ? true : undefined };
    } else out.push(s);
  }
  return out.map(({ weak, ...rest }) => (weak ? { ...rest, weak } : rest));
}

export function sceneSignals(times: number[]): Signal[] {
  return times.map((t) => ({ kind: 'scene' as const, timeSec: t, strength: 1 }));
}

export function markerSignals(times: number[]): Signal[] {
  return times.map((t) => ({ kind: 'marker' as const, timeSec: t, strength: 1 }));
}

/** Per kind: strongest signal counts fully, the rest add 30% each, so one huge moment beats many small ones. */
function aggregate(sigs: Signal[]): number {
  if (!sigs.length) return 0;
  const max = Math.max(...sigs.map((s) => s.strength));
  const sum = sigs.reduce((a, s) => a + s.strength, 0);
  return max + 0.3 * (sum - max);
}

function scoreCluster(sigs: Signal[], o: DetectOptions): number {
  const kinds = new Set<SignalKind>();
  let score = 0;
  for (const kind of Object.keys(o.weights) as SignalKind[]) {
    const ofKind = sigs.filter((s) => s.kind === kind);
    if (ofKind.length) {
      kinds.add(kind);
      score += o.weights[kind] * aggregate(ofKind);
    }
  }
  if (kinds.size >= 2) score *= 1.25;
  return score;
}

function fitWindow(start: number, end: number, peakT: number, duration: number, min: number, max: number): [number, number] {
  let len = end - start;
  if (len > max) {
    start = peakT - max * 0.6;
    len = max;
  } else if (len < min) {
    start = (start + end) / 2 - min / 2;
    len = min;
  }
  let e = start + len;
  if (start < 0) {
    e -= start;
    start = 0;
  }
  if (e > duration) {
    start -= e - duration;
    e = duration;
  }
  return [round2(Math.max(0, start)), round2(Math.min(duration, e))];
}

/** Pure function: signals in, ranked clip windows out. */
export function detectClips(signals: Signal[], durationSec: number, partial: Partial<DetectOptions> = {}): ClipCandidate[] {
  const o: DetectOptions = { ...DEFAULT_DETECT_OPTIONS, ...partial, weights: { ...DEFAULT_DETECT_OPTIONS.weights, ...partial.weights } };
  const valid = signals.filter((s) => s.timeSec >= 0 && s.timeSec <= durationSec).sort((a, b) => a.timeSec - b.timeSec);

  // Clusters are built from strong signals only, so busy scenery can't glue unrelated moments together.
  const seedKinds: SignalKind[] = o.requireStrongSignal ? ['marker', 'audio', 'speech'] : ['marker', 'audio', 'speech', 'scene'];
  const seeds = valid.filter((s) => seedKinds.includes(s.kind));
  const clusters: Signal[][] = [];
  for (const s of seeds) {
    const last = clusters[clusters.length - 1];
    if (last && s.timeSec - last[last.length - 1].timeSec <= o.clusterGapSec) last.push(s);
    else clusters.push([s]);
  }

  const scored = clusters.map((seed) => {
    const first = seed[0].timeSec;
    const last = seed[seed.length - 1].timeSec;
    const rawStart = first - o.preRollSec;
    const rawEnd = last + o.postRollSec;
    // attach scene changes (and any other signals) that fall inside the window
    const inside = valid.filter((s) => s.timeSec >= rawStart && s.timeSec <= rawEnd);
    const peak = inside.reduce((best, s) => (o.weights[s.kind] * s.strength > o.weights[best.kind] * best.strength ? s : best), inside[0]);
    const [startSec, endSec] = fitWindow(rawStart, rawEnd, peak.timeSec, durationSec, o.minClipSec, o.maxClipSec);
    const within = inside.filter((s) => s.timeSec >= startSec && s.timeSec <= endSec);
    return {
      startSec,
      endSec,
      score: round2(scoreCluster(within, o)),
      signals: within,
    };
  });

  // Best first; skip anything that mostly overlaps a clip we already chose.
  scored.sort((a, b) => b.score - a.score);
  const chosen: typeof scored = [];
  for (const c of scored) {
    if (chosen.length >= o.maxClips) break;
    const clash = chosen.some((k) => {
      const overlap = Math.max(0, Math.min(c.endSec, k.endSec) - Math.max(c.startSec, k.startSec));
      const shorter = Math.min(c.endSec - c.startSec, k.endSec - k.startSec);
      return shorter > 0 && overlap / shorter > o.maxOverlap;
    });
    if (!clash) chosen.push(c);
  }

  return chosen.map((c, i) => ({
    rank: i + 1,
    startSec: c.startSec,
    endSec: c.endSec,
    durationSec: round2(c.endSec - c.startSec),
    score: c.score,
    kinds: [...new Set(c.signals.map((s) => s.kind))],
    signals: c.signals,
    confidence: (c.signals.some((x) => !x.weak && x.kind !== 'scene') ? 'high' : 'low') as 'high' | 'low',
  }));
}
