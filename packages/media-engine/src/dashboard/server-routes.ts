import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import { transcribeKey } from '../branding/transcribe';
import type { LayoutMode } from '../branding/types';
import { DEFAULT_BRAND } from '../branding/types';
import type { Encoder } from '../clipping/render';
import { audioCheckJob, autoClipJob, JobRunner, manualClipJob, previewJob } from './jobs';
import { RECORDING_EXT, listRecordings } from './recordings';

export class BadRequest extends Error {}

const LAYOUTS = new Set(['stacked', 'blur-fit', 'fill']);

/** A recording path from the page, checked: inside the folder, a video file, not in a hidden or output folder. */
export async function recordingFrom(root: string, value: unknown): Promise<{ rel: string; abs: string }> {
  const rel = String(value ?? '').replace(/\\/g, '/');
  const abs = path.resolve(root, rel);
  const parts = rel.split('/');
  if (!rel || !abs.startsWith(path.resolve(root) + path.sep) || !RECORDING_EXT.has(path.extname(abs).toLowerCase()) || parts.some((p) => p.startsWith('.') || p === 'clips' || p === '..')) {
    throw new BadRequest('That is not a recording inside the dashboard folder.');
  }
  try {
    await fs.access(abs);
  } catch {
    throw new BadRequest('That recording was not found.');
  }
  return { rel, abs };
}

function settings(body: any, encoder?: Encoder) {
  const layout = LAYOUTS.has(body.layout) ? (body.layout as LayoutMode) : 'stacked';
  const hook = String(body.hook ?? '').slice(0, 120);
  return { layout, hook, autoCaptions: !!body.autoCaptions, encoder };
}

export interface RouteContext {
  root: string;
  jobs: JobRunner;
  encoder?: Encoder;
  liveMarkersFile: string;
}

export async function handleAction(ctx: RouteContext, route: string, body: any): Promise<unknown> {
  const { root, jobs } = ctx;
  if (route === 'preview') {
    const { rel, abs } = await recordingFrom(root, body.recording);
    return { job: previewJob(jobs, root, rel, abs) };
  }
  if (route === 'audio-check') {
    const { abs } = await recordingFrom(root, body.recording);
    return { job: audioCheckJob(jobs, abs) };
  }
  if (route === 'analyze') {
    const { abs } = await recordingFrom(root, body.recording);
    const max = Math.round(Number(body.maxClips ?? 5));
    if (!(max >= 1 && max <= 10)) throw new BadRequest('Clips to find must be between 1 and 10.');
    let liveMarkersFile: string | undefined;
    try {
      await fs.access(ctx.liveMarkersFile);
      liveMarkersFile = ctx.liveMarkersFile;
    } catch {
      /* no phone marks yet */
    }
    return { job: autoClipJob(jobs, abs, { ...settings(body, ctx.encoder), maxClips: max, micStream: body.mic ? 1 : undefined, ai: !!body.ai, tight: !!body.tight, liveMarkersFile }) };
  }
  if (route === 'manual') {
    const { abs } = await recordingFrom(root, body.recording);
    const startSec = Number(body.startSec);
    const endSec = Number(body.endSec);
    if (!Number.isFinite(startSec) || !Number.isFinite(endSec) || startSec < 0) throw new BadRequest('Start and end must be numbers, and the start cannot be negative.');
    if (endSec - startSec < 3) throw new BadRequest('A clip needs to be at least 3 seconds long.');
    if (endSec - startSec > 180) throw new BadRequest('A clip can be at most 3 minutes long.');
    const captions = String(body.captions ?? '');
    if (captions.length > 2000) throw new BadRequest('The captions text is too long (2000 characters at most).');
    return { job: manualClipJob(jobs, abs, { ...settings(body, ctx.encoder), startSec, endSec, captions }) };
  }
  throw new BadRequest('Unknown action.');
}

export async function configInfo(ctx: RouteContext) {
  let hasLiveMarkers = false;
  try {
    hasLiveMarkers = (JSON.parse(await fs.readFile(ctx.liveMarkersFile, 'utf8')) as unknown[]).length > 0;
  } catch {
    /* none */
  }
  return { canTranscribe: !!transcribeKey(), canAi: !!process.env.GEMINI_API_KEY, brand: { title: DEFAULT_BRAND.title, handle: DEFAULT_BRAND.handle }, hasLiveMarkers };
}

export { listRecordings };
