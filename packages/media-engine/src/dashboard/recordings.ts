import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import { ffmpegBin, run, tail } from '../clipping/exec';

export const RECORDING_EXT = new Set(['.mkv', '.mp4', '.mov']);
export const PREVIEW_DIR = '.previews';

export interface RecordingInfo {
  /** Path relative to the dashboard folder, with forward slashes. */
  id: string;
  name: string;
  sizeMB: number;
  modifiedMs: number;
  clipCount: number;
  /** Browser-playable copy, once made. */
  previewId?: string;
}

/** Where the output of one recording goes: <its folder>/clips/<its name>/ */
export function outputDirFor(recordingAbs: string): string {
  return path.join(path.dirname(recordingAbs), 'clips', path.parse(recordingAbs).name);
}

export function previewName(rel: string): string {
  const safe = path.parse(rel).name.replace(/[^A-Za-z0-9._-]+/g, '_').slice(0, 60);
  return `${createHash('sha1').update(rel).digest('hex').slice(0, 8)}_${safe}.mp4`;
}

async function walk(dir: string, depth: number, out: string[]) {
  if (depth > 3) return;
  let entries;
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const e of entries) {
    if (e.name.startsWith('.') || e.name === 'node_modules' || e.name === 'clips') continue;
    const full = path.join(dir, e.name);
    if (e.isDirectory()) await walk(full, depth + 1, out);
    else if (RECORDING_EXT.has(path.extname(e.name).toLowerCase())) out.push(full);
  }
}

export async function listRecordings(root: string): Promise<RecordingInfo[]> {
  const files: string[] = [];
  await walk(root, 0, files);
  const out: RecordingInfo[] = [];
  for (const f of files) {
    const st = await fs.stat(f);
    const rel = path.relative(root, f).split(path.sep).join('/');
    let clipCount = 0;
    try {
      const data = JSON.parse(await fs.readFile(path.join(outputDirFor(f), 'clips.json'), 'utf8'));
      clipCount = (data.rendered ?? []).length;
    } catch {
      /* no clips yet */
    }
    let previewId: string | undefined;
    try {
      const p = await fs.stat(path.join(root, PREVIEW_DIR, previewName(rel)));
      if (p.mtimeMs >= st.mtimeMs) previewId = `${PREVIEW_DIR}/${previewName(rel)}`;
    } catch {
      /* not made yet */
    }
    out.push({ id: rel, name: path.basename(f), sizeMB: Math.round((st.size / 1048576) * 10) / 10, modifiedMs: st.mtimeMs, clipCount, previewId });
  }
  return out.sort((a, b) => b.modifiedMs - a.modifiedMs);
}

/**
 * Browsers cannot play .mkv reliably, so make an .mp4 copy for scrubbing. The video is copied as it is (fast),
 * only the first audio track is converted to AAC.
 */
export async function ensurePreview(root: string, rel: string, recordingAbs: string): Promise<string> {
  const dir = path.join(root, PREVIEW_DIR);
  await fs.mkdir(dir, { recursive: true });
  const out = path.join(dir, previewName(rel));
  const tmp = out.replace(/\.mp4$/, '.part.mp4');
  const r = await run(ffmpegBin(), [
    '-hide_banner', '-nostats', '-loglevel', 'error', '-y',
    '-i', recordingAbs,
    '-map', '0:v:0', '-map', '0:a:0?',
    '-c:v', 'copy', '-c:a', 'aac', '-b:a', '128k',
    '-movflags', '+faststart',
    tmp,
  ]);
  if (r.code !== 0) throw new Error(`Could not make a preview: ${tail(r.stderr)}`);
  await fs.rename(tmp, out);
  return `${PREVIEW_DIR}/${previewName(rel)}`;
}
