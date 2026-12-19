import { WordTiming } from './types';

const SENTENCE_END = /[.!?؟۔…]$/;
const CLAUSE_END = /[,;:،؛]$/;

export interface ChunkOptions {
  /** Most words on screen at once. 2 to 4 feels right for Shorts. */
  maxWords: number;
  maxChars: number;
  /** A pause longer than this starts a new line. */
  maxGapSec: number;
  /** How long the last word of a line stays after it is spoken. */
  holdSec: number;
}

export const DEFAULT_CHUNK: ChunkOptions = { maxWords: 3, maxChars: 24, maxGapSec: 0.5, holdSec: 0.18 };

export interface Chunk {
  words: WordTiming[];
  startSec: number;
  endSec: number;
}

/** Sorts, trims, drops empty words and fixes overlapping times. */
export function cleanWords(words: WordTiming[]): WordTiming[] {
  const out: WordTiming[] = [];
  for (const w of [...words].sort((a, b) => a.startSec - b.startSec)) {
    const text = w.text.replace(/[\r\n\t]+/g, ' ').trim();
    if (!text || !Number.isFinite(w.startSec) || !Number.isFinite(w.endSec)) continue;
    const startSec = Math.max(0, w.startSec);
    const prev = out[out.length - 1];
    if (prev && startSec < prev.endSec) prev.endSec = Math.max(prev.startSec + 0.04, startSec);
    out.push({ text, startSec, endSec: Math.max(w.endSec, startSec + 0.08) });
  }
  return out;
}

export function chunkWords(input: WordTiming[], partial: Partial<ChunkOptions> = {}): Chunk[] {
  const o = { ...DEFAULT_CHUNK, ...partial };
  const words = cleanWords(input);
  const chunks: Chunk[] = [];
  for (const w of words) {
    const cur = chunks[chunks.length - 1];
    const prev = cur?.words[cur.words.length - 1];
    const chars = cur ? cur.words.reduce((a, x) => a + x.text.length + 1, 0) : 0;
    const startNew =
      !cur ||
      cur.words.length >= o.maxWords ||
      chars + w.text.length > o.maxChars ||
      w.startSec - prev!.endSec > o.maxGapSec ||
      SENTENCE_END.test(prev!.text) ||
      (CLAUSE_END.test(prev!.text) && cur.words.length >= 2);
    if (startNew) chunks.push({ words: [w], startSec: w.startSec, endSec: w.endSec });
    else {
      cur!.words.push(w);
      cur!.endSec = w.endSec;
    }
  }
  chunks.forEach((c, i) => {
    const next = chunks[i + 1];
    c.endSec = Math.min(c.endSec + o.holdSec, next ? next.startSec : Infinity);
  });
  return chunks;
}

/** OpenAI Whisper verbose_json with word timestamps: { words: [{ word, start, end }] }. */
export function fromOpenAIWords(words: Array<{ word: string; start: number; end: number }>): WordTiming[] {
  return cleanWords(words.map((w) => ({ text: w.word, startSec: w.start, endSec: w.end })));
}

/** Fallback when only sentence timings exist: spreads words across the segment by length. */
export function wordsFromSegments(segments: Array<{ start: number; end: number; text: string }>): WordTiming[] {
  const out: WordTiming[] = [];
  for (const seg of segments) {
    const ws = seg.text.split(/\s+/).filter(Boolean);
    if (!ws.length) continue;
    const total = ws.reduce((a, w) => a + w.length + 1, 0);
    let t = seg.start;
    for (const w of ws) {
      const d = ((seg.end - seg.start) * (w.length + 1)) / total;
      out.push({ text: w, startSec: t, endSec: t + d });
      t += d;
    }
  }
  return cleanWords(out);
}

/** Accepts Whisper JSON (words preferred, segments as fallback) or a plain array of words. */
export function parseWhisperJson(raw: any): WordTiming[] {
  if (Array.isArray(raw)) {
    if (raw[0] && 'word' in raw[0]) return fromOpenAIWords(raw);
    if (raw[0] && 'startSec' in raw[0]) return cleanWords(raw);
    if (raw[0] && 'text' in raw[0] && 'start' in raw[0]) return wordsFromSegments(raw);
    return [];
  }
  if (raw?.words?.length) return fromOpenAIWords(raw.words);
  if (raw?.segments?.length) {
    const withWords = raw.segments.flatMap((s: any) => s.words ?? []);
    if (withWords.length) return fromOpenAIWords(withWords);
    return wordsFromSegments(raw.segments);
  }
  return [];
}

/** SRT for uploading as a subtitle track (YouTube etc.). Line-level, no word highlight. */
export function toSrt(chunks: Chunk[]): string {
  const t = (s: number) => {
    const ms = Math.round(s * 1000);
    const p = (n: number, l = 2) => String(n).padStart(l, '0');
    return `${p(Math.floor(ms / 3600000))}:${p(Math.floor((ms % 3600000) / 60000))}:${p(Math.floor((ms % 60000) / 1000))},${p(ms % 1000, 3)}`;
  };
  return chunks.map((c, i) => `${i + 1}\n${t(c.startSec)} --> ${t(c.endSec)}\n${c.words.map((w) => w.text).join(' ')}\n`).join('\n');
}

/**
 * Typed captions (one line per caption) spread over a clip. Each line gets time in proportion to its length.
 * The timing is an estimate, not synced to the voice, so it suits short clips and typed text.
 * Returns word timings in recording time, ready for renderClip({ words }).
 */
export function captionTextToWords(text: string, startSec: number, endSec: number): WordTiming[] {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (!lines.length || endSec <= startSec) return [];
  const total = endSec - startSec;
  const margin = total > 6 ? 0.4 : 0;
  const from = startSec + margin;
  const span = total - margin - (total > 6 ? 0.6 : 0);
  const weight = lines.reduce((a, l) => a + l.length + 4, 0);
  const segments: Array<{ start: number; end: number; text: string }> = [];
  let t = from;
  for (const l of lines) {
    const d = (span * (l.length + 4)) / weight;
    segments.push({ start: t, end: t + d, text: l });
    t += d;
  }
  return wordsFromSegments(segments);
}
