import { DEFAULT_DETECT_OPTIONS, SignalKind } from '../clipping';

export interface PublishedClip {
  id: string;
  /** Which signals made this clip a highlight (ClipCandidate.kinds). */
  kinds: SignalKind[];
  publishedAt: Date;
  views: number;
  /** Average share of the clip people watched, 0..1. */
  avgViewedPct: number;
}

/** One number for "how well did it do". More views and more of the clip watched = higher. */
export function performance(c: PublishedClip): number {
  return Math.log10(1 + Math.max(0, c.views)) * Math.min(1, Math.max(0, c.avgViewedPct));
}

export interface WeightReport {
  weights: Record<SignalKind, number>;
  details: Array<{ kind: SignalKind; clips: number; lift: number; before: number; after: number; changed: boolean }>;
}

export interface LearnOptions {
  /** Need at least this many clips with a signal before its weight moves. */
  minClips?: number;
  /** 0..1, how far one round moves a weight toward what the data suggests. */
  rate?: number;
  /** A weight never goes below base/maxFactor or above base*maxFactor. */
  maxFactor?: number;
}

/**
 * Nudges the score weights toward the signals that preceded your better-performing clips.
 * "lift" = average performance of clips with this signal / average of all clips.
 * Small, capped steps, and nothing changes until there is enough data. Weights below are the starting point.
 */
export function learnWeights(
  history: PublishedClip[],
  current: Record<SignalKind, number> = DEFAULT_DETECT_OPTIONS.weights,
  opts: LearnOptions = {},
): WeightReport {
  const minClips = opts.minClips ?? 5;
  const rate = opts.rate ?? 0.5;
  const maxFactor = opts.maxFactor ?? 2;
  const base = DEFAULT_DETECT_OPTIONS.weights;
  const perfs = history.map(performance);
  const overall = perfs.length ? perfs.reduce((a, b) => a + b, 0) / perfs.length : 0;

  const weights = { ...current };
  const details: WeightReport['details'] = [];
  for (const kind of Object.keys(current) as SignalKind[]) {
    const withKind = history.map((c, i) => ({ c, p: perfs[i] })).filter((x) => x.c.kinds.includes(kind));
    const before = current[kind];
    let after = before;
    let lift = 1;
    if (withKind.length >= minClips && overall > 0) {
      lift = withKind.reduce((a, x) => a + x.p, 0) / withKind.length / overall;
      after = before * (1 + rate * (lift - 1));
      after = Math.min(base[kind] * maxFactor, Math.max(base[kind] / maxFactor, after));
      after = Math.round(after * 100) / 100;
    }
    weights[kind] = after;
    details.push({ kind, clips: withKind.length, lift: Math.round(lift * 100) / 100, before, after, changed: after !== before });
  }
  return { weights, details };
}

export interface HourStat {
  /** 0-23 in the given time zone. */
  hour: number;
  clips: number;
  avgPerformance: number;
}

/** Best posting hours from your own results. Hours with fewer than minClips uploads are left out. */
export function bestPostingHours(history: PublishedClip[], utcOffsetMinutes = 300, minClips = 3): HourStat[] {
  const byHour = new Map<number, number[]>();
  for (const c of history) {
    const hour = new Date(c.publishedAt.getTime() + utcOffsetMinutes * 60_000).getUTCHours();
    byHour.set(hour, [...(byHour.get(hour) ?? []), performance(c)]);
  }
  return [...byHour.entries()]
    .filter(([, v]) => v.length >= minClips)
    .map(([hour, v]) => ({ hour, clips: v.length, avgPerformance: Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 1000) / 1000 }))
    .sort((a, b) => b.avgPerformance - a.avgPerformance);
}
