import { spawn } from 'node:child_process';

export interface RunResult {
  code: number | null;
  stdout: string;
  stderr: string;
}

export const ffmpegBin = () => process.env.FFMPEG_PATH || 'ffmpeg';
export const ffprobeBin = () => process.env.FFPROBE_PATH || 'ffprobe';

/** Runs a program without a shell and collects its output. Rejects only if it cannot start or is aborted. */
export function run(cmd: string, args: string[], opts: { signal?: AbortSignal; cwd?: string } = {}): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, signal: opts.signal, cwd: opts.cwd });
    let stdout = '';
    let stderr = '';
    p.stdout.setEncoding('utf8').on('data', (d) => (stdout += d));
    p.stderr.setEncoding('utf8').on('data', (d) => (stderr += d));
    p.on('error', reject);
    p.on('close', (code) => resolve({ code, stdout, stderr }));
  });
}

export function tail(text: string, chars = 600): string {
  return text.length > chars ? '...' + text.slice(-chars) : text;
}

export const FFMPEG_HELP = [
  'VicePulse needs FFmpeg (ffmpeg and ffprobe).',
  '  1. Install it:  winget install Gyan.FFmpeg',
  '  2. Close ALL terminals and VS Code windows, then open a new terminal.',
  '  3. Check it works:  ffmpeg -version   and   ffprobe -version',
  'Still not found? Set the full paths instead (PowerShell, this session only):',
  '  $env:FFMPEG_PATH="C:\\path\\to\\ffmpeg.exe"; $env:FFPROBE_PATH="C:\\path\\to\\ffprobe.exe"',
].join('\n');

/** Returns a plain-language problem description if ffmpeg or ffprobe can't be run, otherwise undefined. */
export async function ffmpegProblem(): Promise<string | undefined> {
  for (const [name, bin] of [['ffmpeg', ffmpegBin()], ['ffprobe', ffprobeBin()]] as const) {
    try {
      const r = await run(bin, ['-version']);
      if (r.code !== 0) return `${name} was found but did not run correctly (${bin}).`;
    } catch (e: any) {
      if (e?.code === 'ENOENT') return `${name} was not found (looked for "${bin}").`;
      throw e;
    }
  }
  return undefined;
}
