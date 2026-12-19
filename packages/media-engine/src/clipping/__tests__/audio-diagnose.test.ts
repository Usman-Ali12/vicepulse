import { strict as assert } from 'node:assert';
import { before, describe, it } from 'node:test';
import { promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { diagnoseAudio, findEcho, sameSound } from '../audio-diagnose';
import { ffmpegBin, run } from '../exec';

let dir: string;
async function make(name: string, audioFilters: string[], src: string, extraInputs: string[][] = []) {
  const file = path.join(dir, name);
  const args = ['-y', '-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=black:s=160x90:r=10:d=30'];
  for (const s of [src, ...extraInputs.map((e) => e[0])]) args.push('-f', 'lavfi', '-i', s);
  args.push('-filter_complex', audioFilters.join(';'), '-map', '0:v');
  const maps = [...new Set([...audioFilters.join(';').matchAll(/\[(out\d*)\]/g)].map((m) => m[1]))];
  for (const m of maps) args.push('-map', `[${m}]`);
  args.push('-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'aac', '-shortest', file);
  const r = await run(ffmpegBin(), args);
  assert.equal(r.code, 0, r.stderr);
  return file;
}
// moving, noisy "game sound": pink noise whose loudness swells and fades
const NOISE = 'anoisesrc=d=30:c=pink:a=0.3:r=48000:seed=7';
const SWELL = 'tremolo=f=0.6:d=0.8';

before(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'diag-'));
});

describe('doubled sound', () => {
  it('finds a copy arriving 81 ms later', async () => {
    const f = await make('echo.mp4', [`[1:a]${SWELL},aecho=1:1:81:1[out]`], NOISE);
    const d = await diagnoseAudio(f);
    assert.ok(d.echo, JSON.stringify(d));
    assert.ok(Math.abs(d.echo!.lagMs - 81) <= 2, `lag ${d.echo!.lagMs}`);
    assert.ok(d.problems.some((p) => p.includes('doubled')));
    assert.ok(d.fixes.some((p) => p.includes('Desktop Audio')));
  });

  it('still finds a quieter copy', async () => {
    const f = await make('echo-soft.mp4', [`[1:a]${SWELL},aecho=1:1:120:0.5[out]`], NOISE);
    const d = await diagnoseAudio(f);
    assert.ok(d.echo && Math.abs(d.echo.lagMs - 120) <= 2, JSON.stringify(d.echo));
  });

  it('finds nothing in clean noisy sound', async () => {
    const f = await make('clean.mp4', [`[1:a]${SWELL}[out]`], NOISE);
    assert.equal((await diagnoseAudio(f)).echo, undefined);
  });

  it('does not mistake steady musical tones for an echo', async () => {
    const f = await make('tones.mp4', ['[1:a][2:a][3:a]amix=inputs=3:normalize=0,tremolo=f=0.4:d=0.6[out]'], 'sine=f=220:d=30:r=48000', [['sine=f=330:d=30:r=48000'], ['sine=f=440:d=30:r=48000']]);
    assert.equal((await diagnoseAudio(f)).echo, undefined);
  });

  it('copes with silence', async () => {
    const f = await make('silence.mp4', ['[1:a]anull[out]'], 'anullsrc=d=30:r=48000');
    const d = await diagnoseAudio(f);
    assert.equal(d.echo, undefined);
  });

  it('findEcho returns nothing for too little audio', () => {
    assert.equal(findEcho(new Float32Array(100)), undefined);
  });
});

describe('tracks', () => {
  it('flags two identical tracks', async () => {
    const f = await make('same.mp4', [`[1:a]${SWELL},asplit[out][out2]`], NOISE);
    const d = await diagnoseAudio(f);
    assert.equal(d.tracks, 2);
    assert.equal(d.identicalTracks, true);
    assert.ok(d.problems.some((p) => p.includes('track 1 and track 2')));
  });

  it('accepts two different tracks', async () => {
    const f = await make('different.mp4', [`[1:a]${SWELL}[out]`, '[2:a]anull[out2]'], NOISE, [['sine=f=500:d=30:r=48000']]);
    const d = await diagnoseAudio(f);
    assert.equal(d.tracks, 2);
    assert.equal(d.identicalTracks, false);
  });

  it('sameSound compares samples', () => {
    const a = new Float32Array(5000).fill(0.1);
    assert.equal(sameSound(a, new Float32Array(a)), true);
    const b = new Float32Array(a);
    b[2000] = 0.5;
    assert.equal(sameSound(a, b), false);
  });
});
