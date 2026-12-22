import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import { buildAss } from '../branding/compose';
import { layoutFor } from '../branding/layout';
import { prepareWorkDir } from '../branding/fonts';
import { ALL_OVERLAYS, BrandConfig, DEFAULT_BRAND, HOOK_PRESETS, LayoutMode, OverlayToggles, UrduFont, WordTiming } from '../branding/types';
import { ffmpegBin, run, tail } from './exec';
import { ClipCandidate } from './types';

export type Encoder = 'auto' | 'h264_qsv' | 'libx264';

export interface RenderOptions {
  outDir: string;
  /** true = 9:16 (1080x1920) for TikTok, Reels and Shorts. false = 16:9 at 1280x720. */
  vertical?: boolean;
  /** 'auto' tries Intel QuickSync first and falls back to libx264 if it fails. */
  encoder?: Encoder;
  audioStream?: number;
  /** Used in file names. Defaults to the recording's file name. */
  baseName?: string;
  signal?: AbortSignal;

  /** Channel branding. Defaults to GTAURDUZONE. Pass false for plain clips with no overlays. */
  brand?: BrandConfig | false;
  /** Word timings in RECORDING time (not clip time). Captions are skipped if empty. */
  words?: WordTiming[];
  /** Opening line shown for the first seconds. Defaults to a rotating preset. */
  hook?: string;
  /** 'stacked' (default): channel header on top, 16:9 gameplay in the middle, captions below.
   *  'blur-fit': whole picture over a blurred background. 'fill': crops to fill the screen. */
  layout?: LayoutMode;
  overlays?: Partial<OverlayToggles>;
  urduFont?: UrduFont;
  /** For layout 'fill': where to crop horizontally, 0 = left edge, 0.5 = centre, 1 = right edge. */
  cropX?: number;
  /** Even out the loudness to around -14 LUFS, the usual target for short video. Default true. */
  normalizeAudio?: boolean;
}

export interface RenderedClip {
  candidate: ClipCandidate;
  file: string;
  thumbnail: string;
  encoderUsed: Exclude<Encoder, 'auto'>;
  /** The opening line that was used. */
  hook?: string;
}

interface Plan {
  width: number;
  height: number;
  graphBase: string;
  logoPath?: string;
  logoHeight: number;
  wm: { x: number; y: number };
}

function plan(o: RenderOptions): Plan {
  const vertical = o.vertical ?? true;
  const mode = o.layout ?? 'stacked';
  const width = vertical ? 1080 : 1280;
  const height = vertical ? 1920 : 720;
  const L = layoutFor(width, height, mode);
  let graphBase: string;
  if (!vertical) {
    graphBase = `[0:v:0]fps=30,scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2[base]`;
  } else if (mode === 'stacked') {
    // Dark blurred background, the 16:9 gameplay at full width in the middle (the header and captions go around it).
    graphBase =
      '[0:v:0]fps=30,split=2[bgsrc][fgsrc];' +
      `[bgsrc]scale=270:480:force_original_aspect_ratio=increase,crop=270:480,boxblur=6:2,scale=${width}:${height},eq=brightness=-0.3:saturation=1.15[bg];` +
      `[fgsrc]scale=${width}:${L.gameH}:force_original_aspect_ratio=decrease,pad=${width}:${L.gameH}:(ow-iw)/2:(oh-ih)/2[fg];` +
      `[bg][fg]overlay=0:${L.gameTop}[base]`;
  } else if (mode === 'fill') {
    const bias = Math.min(1, Math.max(0, o.cropX ?? 0.5));
    graphBase = `[0:v:0]fps=30,scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height}:(iw-${width})*${bias}:(ih-${height})*0.5[base]`;
  } else {
    // Blur a tiny copy and scale it up (cheap), then place the sharp video in the middle.
    graphBase =
      '[0:v:0]fps=30,split=2[bgsrc][fgsrc];' +
      `[bgsrc]scale=270:480:force_original_aspect_ratio=increase,crop=270:480,boxblur=6:2,scale=${width}:${height}[bg];` +
      `[fgsrc]scale=${width}:-2[fg];` +
      '[bg][fg]overlay=(W-w)/2:(H-h)/2[base]';
  }
  const brand = o.brand === false ? undefined : o.brand ?? DEFAULT_BRAND;
  return {
    width,
    height,
    graphBase,
    logoPath: brand?.logoPath ? path.resolve(brand.logoPath) : undefined,
    logoHeight: Math.round(height * (vertical ? 0.05 : 0.09)),
    wm: { x: L.wmX, y: L.wmY },
  };
}

function encoderArgs(enc: Exclude<Encoder, 'auto'>): { args: string[]; pixFmt: string } {
  if (enc === 'h264_qsv') return { args: ['-c:v', 'h264_qsv', '-global_quality', '25'], pixFmt: 'nv12' };
  return { args: ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21'], pixFmt: 'yuv420p' };
}

async function encodeOnce(
  input: string,
  clip: ClipCandidate,
  outFile: string,
  enc: Exclude<Encoder, 'auto'>,
  o: RenderOptions,
  p: Plan,
  workDir: string | undefined,
): Promise<void> {
  const { args, pixFmt } = encoderArgs(enc);
  let graph = p.graphBase;
  let last = 'base';
  if (p.logoPath) {
    graph += `;[1:v]scale=-2:${p.logoHeight},format=rgba,colorchannelmixer=aa=0.9[logo];[${last}][logo]overlay=${p.wm.x}:${p.wm.y}[branded]`;
    last = 'branded';
  }
  graph += workDir ? `;[${last}]ass=cap.ass:fontsdir=fonts,format=${pixFmt}[v]` : `;[${last}]format=${pixFmt}[v]`;

  const r = await run(
    ffmpegBin(),
    [
      '-hide_banner', '-nostats', '-loglevel', 'error', '-y',
      '-ss', String(clip.startSec),
      '-i', path.resolve(input),
      ...(p.logoPath ? ['-i', p.logoPath] : []),
      '-t', String(clip.durationSec),
      '-filter_complex', graph,
      '-map', '[v]',
      '-map', `0:a:${o.audioStream ?? 0}?`,
      ...(o.normalizeAudio === false ? [] : ['-af', 'loudnorm=I=-14:TP=-1.5:LRA=11']),
      ...args,
      '-c:a', 'aac', '-b:a', '160k', '-ar', '48000',
      '-movflags', '+faststart',
      path.resolve(outFile),
    ],
    { signal: o.signal, cwd: workDir },
  );
  if (r.code !== 0) throw new Error(`ffmpeg render (${enc}) failed: ${tail(r.stderr)}`);
}

export async function renderClip(input: string, clip: ClipCandidate, o: RenderOptions): Promise<RenderedClip> {
  await fs.mkdir(o.outDir, { recursive: true });
  const base = o.baseName ?? path.parse(input).name;
  const stem = `${base}_clip${String(clip.rank).padStart(2, '0')}_${Math.round(clip.startSec)}s`;
  const file = path.join(o.outDir, `${stem}.mp4`);
  const thumbnail = path.join(o.outDir, `${stem}.jpg`);

  const p = plan(o);
  const brand = o.brand === false ? undefined : o.brand ?? DEFAULT_BRAND;
  const hook = o.hook || clip.ai?.hook || HOOK_PRESETS[(clip.rank - 1) % HOOK_PRESETS.length];

  let work: Awaited<ReturnType<typeof prepareWorkDir>> | undefined;
  if (brand) {
    const words = (o.words ?? [])
      .filter((w) => w.endSec > clip.startSec && w.startSec < clip.endSec)
      .map((w) => ({ text: w.text, startSec: Math.max(0, w.startSec - clip.startSec), endSec: Math.min(clip.durationSec, w.endSec - clip.startSec) }));
    work = await prepareWorkDir(
      buildAss({
        width: p.width,
        height: p.height,
        durationSec: clip.durationSec,
        words,
        brand,
        layoutMode: o.layout ?? 'stacked',
        urduFont: o.urduFont,
        hook,
        overlays: o.overlays,
        hasLogo: !!p.logoPath,
      }),
    );
  }

  try {
    const wanted = o.encoder ?? 'auto';
    let used: Exclude<Encoder, 'auto'> = wanted === 'auto' ? 'h264_qsv' : wanted;
    try {
      await encodeOnce(input, clip, file, used, o, p, work?.dir);
    } catch (err) {
      if (wanted !== 'auto') throw err;
      used = 'libx264'; // QuickSync not usable on this machine, fall back to software
      await encodeOnce(input, clip, file, used, o, p, work?.dir);
    }

    // Thumbnail from the finished clip, so it shows the overlays and captions.
    const t = await run(
      ffmpegBin(),
      ['-hide_banner', '-nostats', '-loglevel', 'error', '-y', '-ss', String(Math.min(clip.durationSec / 2, 2.5)), '-i', file, '-frames:v', '1', '-vf', 'scale=480:-2', '-q:v', '4', thumbnail],
      { signal: o.signal },
    );
    if (t.code !== 0) throw new Error(`ffmpeg thumbnail failed: ${tail(t.stderr)}`);

    return { candidate: clip, file, thumbnail, encoderUsed: used, hook: brand ? hook : undefined };
  } finally {
    await work?.cleanup();
  }
}

/** Renders one at a time on purpose: two ffmpeg encodes at once will choke a dual-core laptop. */
export async function renderCandidates(
  input: string,
  clips: ClipCandidate[],
  o: RenderOptions,
  onProgress?: (done: number, total: number, clip: RenderedClip) => void,
): Promise<RenderedClip[]> {
  const out: RenderedClip[] = [];
  for (const clip of clips) {
    const rendered = await renderClip(input, clip, o);
    out.push(rendered);
    onProgress?.(out.length, clips.length, rendered);
  }
  return out;
}

export { ALL_OVERLAYS };
