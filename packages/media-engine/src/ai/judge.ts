/**
 * AI second opinion on the clips the signals found. A free-tier Gemini model watches a small copy of each
 * candidate, scores it and suggests an opening line and title. It never creates or publishes clips:
 * if anything fails, you keep the original order.
 * Note: on Google's free tier, what you send may be used to improve their products.
 */
import { promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { ffmpegBin, run, tail } from '../clipping/exec';
import type { ClipCandidate } from '../clipping/types';

export const DEFAULT_JUDGE_MODEL = 'gemini-helium';

export interface Verdict {
  /** 0..10: would a stranger keep watching? */
  score: number;
  hook: string;
  title: string;
  reason: string;
}

export interface JudgeOptions {
  apiKey: string;
  model?: string;
  audioStream?: number;
  signal?: AbortSignal;
  fetchFn?: typeof fetch;
  /** Wait before the one retry when the free limit is hit. */
  retryMs?: number;
  onProgress?: (done: number, total: number) => void;
}

const PROMPT =
  'This is a candidate highlight from a gameplay recording, for a Pakistani Urdu gaming Shorts channel. ' +
  'Judge only what you can see and hear. Score 0-10 how likely a stranger keeps watching: something must happen ' +
  'in the first 2 seconds and have a payoff; menus, loading, driving around or plain cutscenes score low. ' +
  'Reply as JSON: {"score": number, "hook": "Urdu script, at most 6 words, true to this clip, no spoilers", ' +
  '"title": "Roman Urdu or English, at most 70 characters", "reason": "one short English sentence"}';

export function parseVerdict(text: string): Verdict {
  const v = JSON.parse(text.replace(/^\s*```(?:json)?|```\s*$/g, '').trim());
  const score = Number(v.score);
  if (!Number.isFinite(score)) throw new Error('AI reply had no score');
  return {
    score: Math.min(10, Math.max(0, score)),
    hook: String(v.hook ?? '').trim().slice(0, 60),
    title: String(v.title ?? '').trim().slice(0, 100),
    reason: String(v.reason ?? '').trim().slice(0, 200),
  };
}

/** A tiny copy (360p, 10 fps, mono) so uploads stay small on a slow connection. */
async function proxyFor(file: string, c: ClipCandidate, o: JudgeOptions): Promise<Buffer> {
  const tmp = path.join(os.tmpdir(), `vp-judge-${process.pid}-${Date.now()}.mp4`);
  try {
    const r = await run(
      ffmpegBin(),
      ['-hide_banner', '-nostats', '-loglevel', 'error', '-y', '-ss', String(c.startSec), '-i', path.resolve(file), '-t', String(c.durationSec),
        '-map', '0:v:0', '-map', `0:a:${o.audioStream ?? 0}?`, '-vf', 'fps=10,scale=-2:360',
        '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '32', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-ac', '1', '-b:a', '48k', tmp],
      { signal: o.signal },
    );
    if (r.code !== 0) throw new Error(`ffmpeg preview for AI failed: ${tail(r.stderr)}`);
    return await fs.readFile(tmp);
  } finally {
    await fs.rm(tmp, { force: true });
  }
}

async function judgeOne(file: string, c: ClipCandidate, o: JudgeOptions): Promise<Verdict> {
  const video = await proxyFor(file, c, o);
  if (video.length > 14 * 1024 * 1024) throw new Error('clip is too big to send to the AI');
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${o.model ?? DEFAULT_JUDGE_MODEL}:generateContent`;
  const body = JSON.stringify({
    contents: [{ parts: [{ inline_data: { mime_type: 'video/mp4', data: video.toString('base64') } }, { text: PROMPT }] }],
    generationConfig: { responseMimeType: 'application/json' },
  });
  for (let attempt = 0; ; attempt++) {
    const res = await (o.fetchFn ?? fetch)(url, {
      method: 'POST',
      headers: { 'x-goog-api-key': o.apiKey, 'Content-Type': 'application/json' },
      body,
      signal: o.signal,
    });
    if ((res.status === 429 || res.status === 503) && attempt === 0) {
      await new Promise((r) => setTimeout(r, o.retryMs ?? 30_000));
      continue;
    }
    if (!res.ok) throw new Error(`AI error ${res.status}: ${tail(await res.text(), 200)}`);
    const json: any = await res.json();
    return parseVerdict((json.candidates?.[0]?.content?.parts ?? []).map((p: any) => p.text ?? '').join(''));
  }
}

/**
 * Judges every candidate, then keeps the best `keep`. Moments you marked yourself always stay.
 * If any clip cannot be judged, the original order is kept so a bad connection never hides a highlight.
 */
export async function judgeCandidates(
  file: string,
  candidates: ClipCandidate[],
  keep: number,
  o: JudgeOptions,
): Promise<{ candidates: ClipCandidate[]; warnings: string[] }> {
  const judged: ClipCandidate[] = [];
  const warnings: string[] = [];
  for (const c of candidates) {
    try {
      judged.push({ ...c, ai: await judgeOne(file, c, o) });
    } catch (e: any) {
      warnings.push(`AI check skipped: ${String(e?.message ?? e).slice(0, 250)}`);
      break;
    }
    o.onProgress?.(judged.length, candidates.length);
  }
  const rerank = (list: ClipCandidate[]) => list.map((c, i) => ({ ...c, rank: i + 1 }));
  if (judged.length < candidates.length) {
    const marked = candidates.filter((c) => c.kinds.includes('marker'));
    const rest = candidates.filter((c) => !c.kinds.includes('marker'));
    return { candidates: rerank([...marked, ...rest].slice(0, Math.max(keep, marked.length))), warnings };
  }
  const best = [...judged].sort((a, b) => Number(b.kinds.includes('marker')) - Number(a.kinds.includes('marker')) || b.ai!.score - a.ai!.score || b.score - a.score);
  const marked = best.filter((c) => c.kinds.includes('marker')).length;
  return { candidates: rerank(best.slice(0, Math.max(keep, marked))), warnings };
}
