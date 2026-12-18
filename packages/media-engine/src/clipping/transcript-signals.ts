import { Signal } from './types';

export interface TranscriptSegment {
  startSec: number;
  endSec: number;
  text: string;
}

/** Whisper's verbose_json segments use start / end / text. */
export function fromWhisperSegments(segments: Array<{ start: number; end: number; text: string }>): TranscriptSegment[] {
  return segments.map((s) => ({ startSec: s.start, endSec: s.end, text: s.text }));
}

/** English, Roman Urdu and Urdu script reactions. Extend this list with the words YOU say when something big happens. */
export const DEFAULT_REACTION_WORDS: string[] = [
  // English
  'oh my god', 'omg', 'no way', 'what the', 'insane', 'wow', "let's go", 'lets go', 'clutch', 'headshot',
  'killed', 'got him', 'wasted', 'busted', 'crash', 'explosion', 'run', 'help', 'oh no', 'holy',
  // Roman Urdu
  'yaar', 'ya allah', 'oh bhai', 'kya baat', 'zabardast', 'maar diya', 'bach gaya', 'bhaag', 'pakro', 'arre', 'wah', 'tauba',
  // Urdu script
  'یار', 'یا اللہ', 'زبردست', 'واہ', 'بھاگو', 'مار دیا', 'بچ گیا', 'توبہ', 'ارے',
];

export interface TranscriptSignalOptions {
  keywords?: string[];
  /** Segments scoring below this are ignored. */
  minStrength?: number;
}

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

function countHits(text: string, words: string[]): number {
  const lower = text.toLowerCase();
  let hits = 0;
  for (const w of words) {
    const needle = w.toLowerCase();
    // Latin words must match whole words ("run" must not match "brunch"); Urdu script is matched as written.
    const isLatin = /^[\x00-\x7f]+$/.test(needle);
    const re = isLatin
      ? new RegExp(`(^|[^a-z0-9'])${needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^a-z0-9'])`)
      : null;
    if (re ? re.test(lower) : lower.includes(needle)) hits++;
  }
  return hits;
}

/**
 * Turns transcript segments into 'speech' signals. A segment gets points for reaction words,
 * exclamation marks and fast talking. Calm commentary scores 0 and is dropped.
 */
export function transcriptSignals(segments: TranscriptSegment[], opts: TranscriptSignalOptions = {}): Signal[] {
  const words = opts.keywords ?? DEFAULT_REACTION_WORDS;
  const minStrength = opts.minStrength ?? 0.4;
  const out: Signal[] = [];
  for (const seg of segments) {
    const text = seg.text.trim();
    if (!text) continue;
    const hits = countHits(text, words);
    let strength = Math.min(hits, 3) * 0.3;
    if (hits > 0 && /[!！]/.test(text)) strength += 0.2;
    const secs = Math.max(0.5, seg.endSec - seg.startSec);
    const wordCount = text.split(/\s+/).length;
    if (hits > 0 && wordCount / secs > 3.5) strength += 0.2; // fast talking only counts together with a reaction word
    strength = clamp01(strength);
    if (strength >= minStrength) out.push({ kind: 'speech', timeSec: (seg.startSec + seg.endSec) / 2, strength });
  }
  return out;
}
