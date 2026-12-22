import { randomBytes } from 'node:crypto';
import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import { captionTextToWords } from '../branding/captions';
import { judgeCandidates } from '../ai/judge';
import { transcribeKey, transcribeRange } from '../branding/transcribe';
import type { LayoutMode, WordTiming } from '../branding/types';
import { diagnoseAudio } from '../clipping/audio-diagnose';
import { analyzeRecording } from '../clipping/pipeline';
import { probeDuration } from '../clipping/probe';
import { Encoder, renderCandidates, renderClip } from '../clipping/render';
import type { ClipCandidate } from '../clipping/types';
import { ensurePreview, outputDirFor } from './recordings';

export interface Job {
  id: string;
  kind: 'preview' | 'auto' | 'manual' | 'audio';
  title: string;
  status: 'queued' | 'running' | 'done' | 'failed';
  message: string;
  progress?: number;
  error?: string;
  /** Extra lines to show under the message (for example what to fix). */
  details?: string[];
}

type Update = (message: string, progress?: number, details?: string[]) => void;

/** One job at a time on purpose: two ffmpeg jobs together will freeze a dual-core laptop. */
export class JobRunner {
  private jobs: Job[] = [];
  private chain: Promise<unknown> = Promise.resolve();

  add(kind: Job['kind'], title: string, fn: (update: Update) => Promise<void>): Job {
    const job: Job = { id: randomBytes(5).toString('hex'), kind, title, status: 'queued', message: 'Waiting for its turn...' };
    this.jobs.push(job);
    if (this.jobs.length > 40) this.jobs.splice(0, this.jobs.length - 40);
    this.chain = this.chain.then(async () => {
      job.status = 'running';
      job.message = 'Starting...';
      try {
        let last = 'Done';
        await fn((message, progress, details) => {
          job.message = message;
          last = message;
          if (progress !== undefined) job.progress = progress;
          if (details) job.details = details;
        });
        job.status = 'done';
        job.message = last.startsWith('Done') || /^(No |Heads up|Found|Audio|Problem)/.test(last) ? last : 'Done';
        job.progress = 100;
      } catch (e: any) {
        job.status = 'failed';
        job.message = 'Failed';
        job.error = String(e?.message ?? e).slice(0, 600);
      }
    });
    return job;
  }

  list(): Job[] {
    return [...this.jobs].reverse();
  }

  idle(): Promise<void> {
    return this.chain.then(() => undefined);
  }
}

export interface ClipSettings {
  layout?: LayoutMode;
  hook?: string;
  autoCaptions?: boolean;
  encoder?: Encoder;
}

async function readClipsJson(dir: string): Promise<any | undefined> {
  try {
    return JSON.parse(await fs.readFile(path.join(dir, 'clips.json'), 'utf8'));
  } catch {
    return undefined;
  }
}

async function wordsFor(file: string, c: { startSec: number; endSec: number }, s: ClipSettings, captionText?: string): Promise<WordTiming[]> {
  if (captionText?.trim()) return captionTextToWords(captionText, c.startSec, c.endSec);
  const key = transcribeKey();
  if (s.autoCaptions && key) return transcribeRange(file, c.startSec, c.endSec, { ...key, language: 'ur' });
  return [];
}

export const previewJob = (runner: JobRunner, root: string, rel: string, abs: string) =>
  runner.add('preview', `Preparing preview of ${path.basename(abs)}`, async (update) => {
    update('Making a playable copy...');
    await ensurePreview(root, rel, abs);
  });

export interface AutoOptions extends ClipSettings {
  maxClips?: number;
  /** Zero-based audio track that holds the mic. */
  micStream?: number;
  liveMarkersFile?: string;
  /** Let the free AI model pick the best moments and write hooks. */
  ai?: boolean;
  tight?: boolean;
}

export const autoClipJob = (runner: JobRunner, abs: string, o: AutoOptions) =>
  runner.add('auto', `Auto-clip ${path.basename(abs)}`, async (update) => {
    update('Looking for highlights...', 5);
    const result = await analyzeRecording(abs, {
      maxClips: (o.maxClips ?? 5) * (o.ai ? 2 : 1),
      ...(o.tight ? { preRollSec: 2, postRollSec: 10 } : {}),
      micStream: o.micStream,
      liveMarkersFile: o.liveMarkersFile,
    });
    if (o.ai && process.env.GEMINI_API_KEY) {
      const judged = await judgeCandidates(abs, result.candidates, o.maxClips ?? 5, {
        apiKey: process.env.GEMINI_API_KEY,
        model: process.env.GEMINI_MODEL || undefined,
        onProgress: (d, t) => update(`AI is watching clip ${d} of ${t}...`, 10),
      });
      result.candidates = judged.candidates;
      result.warnings.push(...judged.warnings);
    }
    for (const w of result.warnings) update(w);
    let audioNote: string[] | undefined;
    try {
      const diag = await diagnoseAudio(abs);
      if (diag.problems.length) {
        audioNote = [...diag.problems, ...diag.fixes];
        result.warnings.push(...diag.problems);
        update('Heads up: audio problem found (details below). Making the clips anyway...', 10, audioNote);
      }
    } catch {
      /* the audio check is optional */
    }
    const outDir = outputDirFor(abs);
    if (!result.candidates.length) {
      update('No highlights found. Try marking moments with your phone, or pick a clip by hand.', 100);
    }
    let words: WordTiming[] = [];
    if (o.autoCaptions && transcribeKey()) {
      for (const c of result.candidates) {
        update(`Getting captions for clip ${c.rank}...`);
        words = words.concat(await wordsFor(abs, c, o));
      }
    }
    const rendered = await renderCandidates(
      abs,
      result.candidates,
      { outDir, encoder: o.encoder ?? 'auto', audioStream: 0, layout: o.layout ?? 'stacked', hook: o.hook || undefined, words },
      (done, total) => update(`Rendering clip ${done} of ${total}...`, 20 + Math.round((done / total) * 75), audioNote),
    );
    // keep clips you picked by hand earlier
    const old = await readClipsJson(outDir);
    const manual = (old?.rendered ?? []).filter((r: any) => r?.candidate?.manual);
    await fs.mkdir(outDir, { recursive: true });
    const { series, ...summary } = result as any;
    await fs.writeFile(path.join(outDir, 'clips.json'), JSON.stringify({ recording: abs, ...summary, rendered: [...rendered, ...manual] }, null, 2));
  });

export interface ManualOptions extends ClipSettings {
  startSec: number;
  endSec: number;
  captions?: string;
}

export const manualClipJob = (runner: JobRunner, abs: string, o: ManualOptions) =>
  runner.add('manual', `Clip ${o.startSec.toFixed(1)}s to ${o.endSec.toFixed(1)}s of ${path.basename(abs)}`, async (update) => {
    update('Checking the recording...', 5);
    const duration = await probeDuration(abs);
    if (o.startSec >= duration) throw new Error(`The start is after the end of the recording (${duration.toFixed(1)} s).`);
    const endSec = Math.min(o.endSec, duration);
    const outDir = outputDirFor(abs);
    const existing = await readClipsJson(outDir);
    const rank = ((existing?.rendered ?? []).filter((r: any) => r?.candidate?.manual).length || 0) + 1;
    const clip: ClipCandidate = {
      rank,
      startSec: o.startSec,
      endSec,
      durationSec: Math.round((endSec - o.startSec) * 100) / 100,
      score: 0,
      kinds: ['marker'],
      signals: [],
      confidence: 'high',
      manual: true,
    };
    update('Getting captions ready...', 15);
    const words = await wordsFor(abs, clip, o, o.captions);
    update('Rendering the clip...', 30);
    const r = await renderClip(abs, clip, {
      outDir,
      baseName: `${path.parse(abs).name}_manual`,
      encoder: o.encoder ?? 'auto',
      layout: o.layout ?? 'stacked',
      hook: o.hook || undefined,
      words,
    });
    const data = existing ?? { recording: abs, durationSec: duration, signals: [], candidates: [], audioStats: {}, warnings: [], rendered: [] };
    data.rendered = [...(data.rendered ?? []), r];
    await fs.writeFile(path.join(outDir, 'clips.json'), JSON.stringify(data, null, 2));
  });

export const audioCheckJob = (runner: JobRunner, abs: string) =>
  runner.add('audio', `Check audio of ${path.basename(abs)}`, async (update) => {
    update('Listening to the audio...', 20);
    const d = await diagnoseAudio(abs);
    if (!d.problems.length) update('No problems found: no doubled sound, and the tracks differ from each other.', 100, []);
    else update(`Problem found: ${d.problems.length === 1 ? 'one issue' : d.problems.length + ' issues'}. See below.`, 100, [...d.problems, '— What to try —', ...d.fixes]);
  });
