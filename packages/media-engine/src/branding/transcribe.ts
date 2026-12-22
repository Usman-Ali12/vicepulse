import { promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { ffmpegBin, run, tail } from '../clipping/exec';
import { fromOpenAIWords } from './captions';
import { WordTiming } from './types';

export interface TranscribeOptions {
  apiKey: string;
  /** 'ur' for Urdu. Leave out to let the model detect it. */
  language?: string;
  model?: string;
  /** 'groq' has a free tier and uses whisper-large-v3-turbo. */
  provider?: 'openai' | 'groq';
  signal?: AbortSignal;
}

/**
 * Word timings for one stretch of a recording, using OpenAI's transcription API.
 * Returned times are recording time (the start offset is added back).
 * NOTE: needs a paid API key and was not run in testing. Check the model name and language support
 * in OpenAI's docs. You can also bring your own transcript with parseWhisperJson().
 */
export async function transcribeRange(file: string, startSec: number, endSec: number, o: TranscribeOptions): Promise<WordTiming[]> {
  const tmp = path.join(os.tmpdir(), `vp-audio-${process.pid}-${Date.now()}.mp3`);
  try {
    const r = await run(
      ffmpegBin(),
      ['-hide_banner', '-nostats', '-loglevel', 'error', '-y', '-ss', String(startSec), '-i', file, '-t', String(endSec - startSec), '-vn', '-ac', '1', '-ar', '16000', '-b:a', '48k', tmp],
      { signal: o.signal },
    );
    if (r.code !== 0) throw new Error(`ffmpeg audio extraction failed: ${tail(r.stderr)}`);

    const form = new FormData();
    form.append('file', new Blob([await fs.readFile(tmp)]), 'clip.mp3');
    form.append('model', o.model ?? (o.provider === 'groq' ? 'whisper-large-v3-turbo' : 'whisper-1'));
    form.append('response_format', 'verbose_json');
    form.append('timestamp_granularities[]', 'word');
    if (o.language) form.append('language', o.language);

    const res = await fetch(o.provider === 'groq' ? 'https://api.groq.com/openai/v1/audio/transcriptions' : 'https://api.openai.com/v1/audio/transcriptions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${o.apiKey}` },
      body: form,
      signal: o.signal,
    });
    if (!res.ok) throw new Error(`Transcription API error ${res.status}: ${tail(await res.text(), 300)}`);
    const json: any = await res.json();
    return fromOpenAIWords(json.words ?? []).map((w) => ({ ...w, startSec: w.startSec + startSec, endSec: w.endSec + startSec }));
  } finally {
    await fs.rm(tmp, { force: true });
  }
}

/** The transcription key to use: Groq (free tier) if set, otherwise OpenAI (paid). */
export function transcribeKey(): { apiKey: string; provider: 'openai' | 'groq' } | undefined {
  if (process.env.GROQ_API_KEY) return { apiKey: process.env.GROQ_API_KEY, provider: 'groq' };
  if (process.env.OPENAI_API_KEY) return { apiKey: process.env.OPENAI_API_KEY, provider: 'openai' };
  return undefined;
}
