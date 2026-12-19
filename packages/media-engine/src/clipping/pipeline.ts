import { audioSignals, detectClips, loudnessStats, LoudnessStats, markerSignals, sceneSignals } from './detect';
import { rmsPerSecond } from './audio-peaks';
import { loadMarkers } from './markers';
import { liveMarkersForRecording } from './live-markers';
import { probeAudioStreamCount, probeDuration } from './probe';
import { sceneChanges } from './scene-changes';
import { TranscriptSegment, transcriptSignals } from './transcript-signals';
import { ClipCandidate, DetectOptions, RmsSample, Signal } from './types';

export interface AnalyzeOptions extends Partial<DetectOptions> {
  /** Audio track with the game sound (0 = first track). */
  audioStream?: number;
  /** Audio track with your mic. Loud moments on it count as 'speech' (your reactions). */
  micStream?: number;
  /** Transcript segments (e.g. from Whisper). Reaction words become 'speech' signals. */
  transcript?: TranscriptSegment[];
  sceneThreshold?: number;
  /** The live-markers.json the dashboard's phone button writes. Marks are matched to this recording by time. */
  liveMarkersFile?: string;
  /** Any other signals you want to add. */
  extraSignals?: Signal[];
  /** Also return the per-second loudness, to tune thresholds. */
  includeSeries?: boolean;
  signal?: AbortSignal;
}

export interface AnalysisResult {
  durationSec: number;
  signals: Signal[];
  candidates: ClipCandidate[];
  /** What counted as "loud" for each track. Compare with the series to tune audioZThreshold. */
  audioStats: { game?: LoudnessStats; mic?: LoudnessStats };
  warnings: string[];
  series?: { game?: RmsSample[]; mic?: RmsSample[] };
}

/**
 * Finds highlight clips in one recording. Steps run one after another (not in parallel)
 * so the job stays light on a dual-core CPU.
 */
export async function analyzeRecording(file: string, opts: AnalyzeOptions = {}): Promise<AnalysisResult> {
  const { audioStream, micStream, transcript, sceneThreshold, extraSignals = [], includeSeries, liveMarkersFile, signal, ...detectOpts } = opts;
  const warnings: string[] = [];
  const durationSec = await probeDuration(file);
  const trackCount = await probeAudioStreamCount(file);

  const signals: Signal[] = [];
  const audioStats: AnalysisResult['audioStats'] = {};
  const series: NonNullable<AnalysisResult['series']> = {};

  const markers = [...(await loadMarkers(file)), ...(liveMarkersFile ? await liveMarkersForRecording(liveMarkersFile, file, durationSec) : [])];
  signals.push(...markerSignals(markers.map((m) => m.timeSec)));

  let gameRms: RmsSample[] | undefined;
  let micRms: RmsSample[] | undefined;
  const gameTrack = audioStream ?? 0;
  if (gameTrack < trackCount) {
    const rms = await rmsPerSecond(file, { audioStream: gameTrack, signal });
    audioStats.game = loudnessStats(rms, detectOpts);
    signals.push(...audioSignals(rms, detectOpts, 'audio'));
    if (includeSeries) series.game = rms;
    gameRms = rms;
  } else {
    warnings.push(`Audio track ${gameTrack} not found (recording has ${trackCount}). Skipped game-audio peaks.`);
  }

  if (micStream !== undefined) {
    if (micStream < trackCount && micStream !== gameTrack) {
      const rms = await rmsPerSecond(file, { audioStream: micStream, signal });
      audioStats.mic = loudnessStats(rms, detectOpts);
      signals.push(...audioSignals(rms, detectOpts, 'speech'));
      if (includeSeries) series.mic = rms;
      micRms = rms;
    } else {
      warnings.push(`Mic track ${micStream} not usable (recording has ${trackCount} audio tracks, game track is ${gameTrack}). Skipped mic peaks.`);
    }
  }

  signals.push(...sceneSignals(await sceneChanges(file, { threshold: sceneThreshold, signal })));
  if (transcript?.length) signals.push(...transcriptSignals(transcript));
  signals.push(...extraSignals);

  // Too few clear highlights? Add weaker hints so there is always something to review, labelled low confidence.
  const maxClips = detectOpts.maxClips ?? 5;
  const minClips = Math.min(detectOpts.minClips ?? (durationSec >= 30 ? 3 : 0), maxClips);
  let candidates = detectClips(signals, durationSec, detectOpts);
  if (candidates.length < minClips) {
    const relaxed: Signal[] = [
      ...(gameRms ? audioSignals(gameRms, detectOpts, 'audio', 3) : []),
      ...(micRms ? audioSignals(micRms, detectOpts, 'speech', 3) : []),
    ].filter((x) => x.weak);
    const all = [...signals, ...relaxed];
    candidates = detectClips(all, durationSec, { ...detectOpts, maxClips });
    signals.push(...relaxed);
  }

  return {
    durationSec,
    signals,
    candidates,
    audioStats,
    warnings,
    ...(includeSeries ? { series } : {}),
  };
}
