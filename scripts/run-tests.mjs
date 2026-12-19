// Runs every *.test.ts file. Works the same on Windows, macOS and Linux (no shell globs needed).
import { spawnSync } from 'node:child_process';
import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

// Most tests make and read real video, so check FFmpeg first and explain clearly if it is missing.
for (const [name, bin] of [['ffmpeg', process.env.FFMPEG_PATH || 'ffmpeg'], ['ffprobe', process.env.FFPROBE_PATH || 'ffprobe']]) {
  const r = spawnSync(bin, ['-version'], { stdio: 'ignore' });
  if (r.error || r.status !== 0) {
    console.error(`\n${name} was not found or did not run (looked for "${bin}").\n`);
    console.error('VicePulse needs FFmpeg (ffmpeg and ffprobe).');
    console.error('  1. Install it:  winget install Gyan.FFmpeg');
    console.error('  2. Close ALL terminals and VS Code windows, then open a new terminal.');
    console.error('  3. Check it works:  ffmpeg -version   and   ffprobe -version');
    console.error('Still not found? Set the full paths (PowerShell, this session only):');
    console.error('  $env:FFMPEG_PATH="C:\\path\\to\\ffmpeg.exe"; $env:FFPROBE_PATH="C:\\path\\to\\ffprobe.exe"\n');
    process.exit(1);
  }
}

function find(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name.startsWith('.')) continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) find(full, out);
    else if (name.endsWith('.test.ts')) out.push(full);
  }
  return out;
}

// --quick skips the slowest files (they render real video or click through the dashboard page)
const quick = process.argv.includes('--quick');
const SLOW = ['ui.test.ts', 'actions.test.ts', 'audio-diagnose.test.ts'];
const files = find('packages').filter((f) => !(quick && SLOW.some((s) => f.endsWith(s))));
if (!files.length) {
  console.error('No test files found');
  process.exit(1);
}
const r = spawnSync(process.execPath, ['--import', 'tsx', '--test', ...files], { stdio: 'inherit' });
process.exit(r.status ?? 1);
