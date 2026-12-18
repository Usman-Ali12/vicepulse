export type SignalKind = 'marker' | 'audio' | 'scene' | 'speech';

export interface Signal {
  kind: SignalKind;
  /** Seconds from the start of the recording. */
  timeSec: number;
  /** 0..1. How strong this signal is. */
  strength: number;
}

export interface RmsSample {
  /** Centre of the 1-second window, in seconds. */
  timeSec: number;
  /** RMS loudness in dBFS (0 is the loudest possible, -90 is silence). */
  db: number;
}

export interface ClipCandidate {
  /** 1 = best. */
  rank: number;
  startSec: number;
  endSec: number;
  durationSec: number;
  score: number;
  kinds: SignalKind[];
  signals: Signal[];
}

export interface DetectOptions {
  /** How many clips to keep at most. */
  maxClips: number;
  minClipSec: number;
  maxClipSec: number;
  /** Seconds kept before the first signal of a cluster. */
  preRollSec: number;
  /** Seconds kept after the last signal of a cluster. */
  postRollSec: number;
  /** Signals closer together than this belong to the same moment. */
  clusterGapSec: number;
  /** Robust z-score a loudness peak must reach (median/MAD based). */
  audioZThreshold: number;
  /** Floor for the loudness spread, so very steady audio doesn't create fake peaks. */
  minSigmaDb: number;
  /** Peaks quieter than this (dBFS) are ignored. */
  minPeakDb: number;
  /** A loudness peak must be the loudest within +/- this many seconds. */
  peakNeighborhood: number;
  /** If true, scene changes alone never create a clip. */
  requireStrongSignal: boolean;
  /** Max share of the shorter clip that may overlap an already chosen clip. */
  maxOverlap: number;
  weights: Record<SignalKind, number>;
}

export const DEFAULT_DETECT_OPTIONS: DetectOptions = {
  maxClips: 5,
  minClipSec: 12,
  maxClipSec: 45,
  preRollSec: 6,
  postRollSec: 4,
  clusterGapSec: 8,
  audioZThreshold: 2.5,
  minSigmaDb: 2,
  minPeakDb: -45,
  peakNeighborhood: 2,
  requireStrongSignal: true,
  maxOverlap: 0.2,
  weights: { marker: 3, audio: 2, scene: 0.4, speech: 1 },
};
