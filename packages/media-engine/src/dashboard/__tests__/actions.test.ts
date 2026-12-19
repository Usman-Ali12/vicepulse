import { strict as assert } from 'node:assert';
import { after, before, describe, it } from 'node:test';
import { promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { ffmpegBin, ffprobeBin, run } from '../../clipping/exec';
import { JobRunner } from '../jobs';
import { Dashboard, startDashboard } from '../server';
import { makeRecording } from './helpers';

const H = { 'X-VicePulse': '1', 'Content-Type': 'application/json' };

describe('JobRunner', () => {
  it('runs one job at a time, in order, and records failures', async () => {
    const runner = new JobRunner();
    let running = 0;
    let maxRunning = 0;
    const order: string[] = [];
    const work = (name: string, fail = false) => async () => {
      running++;
      maxRunning = Math.max(maxRunning, running);
      await new Promise((r) => setTimeout(r, 20));
      order.push(name);
      running--;
      if (fail) throw new Error('boom');
    };
    runner.add('manual', 'a', work('a'));
    runner.add('manual', 'b', work('b', true));
    runner.add('manual', 'c', work('c'));
    await runner.idle();
    assert.equal(maxRunning, 1);
    assert.deepEqual(order, ['a', 'b', 'c']);
    const byTitle = Object.fromEntries(runner.list().map((j) => [j.title, j]));
    assert.equal(byTitle.a.status, 'done');
    assert.equal(byTitle.b.status, 'failed');
    assert.match(byTitle.b.error!, /boom/);
    assert.equal(byTitle.c.status, 'done');
  });
});

describe('dashboard actions', () => {
  let root: string;
  let d: Dashboard;
  const post = (p: string, body: unknown = {}) => fetch(new URL(p, d.localUrl), { method: 'POST', headers: H, body: JSON.stringify(body) });
  const get = async (p: string) => (await fetch(new URL(p, d.localUrl))).json();
  const REC = '2026-12-18 05-00-00.mkv';
  const probe = async (f: string) => JSON.parse((await run(ffprobeBin(), ['-v', 'error', '-show_entries', 'stream=codec_type,codec_name,width,height', '-of', 'json', f])).stdout);

  before(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'acts-'));
    await makeRecording(path.join(root, REC));
    await fs.mkdir(path.join(root, 'clips'));
    await fs.copyFile(path.join(root, REC), path.join(root, 'clips', 'old.mkv'));
    await fs.mkdir(path.join(root, '.hidden'));
    await fs.copyFile(path.join(root, REC), path.join(root, '.hidden', 'x.mkv'));
    await fs.writeFile(path.join(root, 'notes.txt'), 'hi');
    d = await startDashboard({ root, port: 0, encoder: 'libx264' });
  });
  after(() => d.close());

  it('lists only real recordings, not output folders, hidden folders or other files', async () => {
    const { recordings } = await get('/api/recordings');
    assert.deepEqual(recordings.map((r: any) => r.name), [REC]);
    assert.equal(recordings[0].clipCount, 0);
    assert.equal(recordings[0].previewId, undefined);
  });

  it('refuses recordings it should not touch, and bad numbers', async () => {
    for (const recording of ['../x.mkv', 'clips/old.mkv', '.hidden/x.mkv', 'notes.txt', 'missing.mkv', '', '..\\x.mkv']) {
      const r = await post('/api/manual', { recording, startSec: 1, endSec: 9 });
      assert.equal(r.status, 400, recording);
    }
    assert.equal((await post('/api/manual', { recording: REC, startSec: 5, endSec: 6 })).status, 400);
    assert.equal((await post('/api/manual', { recording: REC, startSec: 0, endSec: 400 })).status, 400);
    assert.equal((await post('/api/manual', { recording: REC, startSec: 'x', endSec: 9 })).status, 400);
    assert.equal((await post('/api/manual', { recording: REC, startSec: -3, endSec: 9 })).status, 400);
    assert.equal((await post('/api/manual', { recording: REC, startSec: 1, endSec: 9, captions: 'x'.repeat(2001) })).status, 400);
    assert.equal((await post('/api/analyze', { recording: REC, maxClips: 99 })).status, 400);
    assert.equal((await get('/api/jobs')).jobs.length, 0);
  });

  it('makes a browser-playable preview of an mkv', async () => {
    const res = await post('/api/preview', { recording: REC });
    assert.equal(res.status, 200);
    await d.idle();
    const { recordings } = await get('/api/recordings');
    const id = recordings[0].previewId;
    assert.ok(id, 'no previewId');
    const p = await probe(path.join(root, id));
    assert.ok(p.streams.some((s: any) => s.codec_name === 'h264'));
    assert.ok(p.streams.some((s: any) => s.codec_name === 'aac'));
    const part = await fetch(new URL(`/media?p=${encodeURIComponent(id)}`, d.localUrl), { headers: { Range: 'bytes=0-99' } });
    assert.equal(part.status, 206);
    // previews are not listed as recordings
    assert.equal(recordings.length, 1);
  });

  it('cuts a clip by hand with typed captions, in the stacked layout', async () => {
    const res = await post('/api/manual', { recording: REC, startSec: 5, endSec: 17, captions: 'یار یہ کیا\nWait for it', hook: 'یہ دیکھو!' });
    assert.equal(res.status, 200);
    await d.idle();
    const job = (await get('/api/jobs')).jobs.find((j: any) => j.kind === 'manual');
    assert.equal(job.status, 'done', job.error);
    const { clips } = await get('/api/clips');
    assert.equal(clips.length, 1);
    assert.equal(clips[0].manual, true);
    assert.equal(clips[0].hook, 'یہ دیکھو!');
    const p = await probe(clips[0].path);
    const v = p.streams.find((s: any) => s.codec_type === 'video');
    assert.equal(v.width, 1080);
    assert.equal(v.height, 1920);
    // a second clip by hand gets the next number and its own file
    await post('/api/manual', { recording: REC, startSec: 20, endSec: 32 });
    await d.idle();
    const again = (await get('/api/clips')).clips;
    assert.equal(again.length, 2);
    assert.notEqual(again[0].path, again[1].path);
  });

  it('auto-clips the recording and keeps the clips picked by hand', async () => {
    assert.equal((await post('/api/analyze', { recording: REC, maxClips: 2 })).status, 200);
    await d.idle();
    const job = (await get('/api/jobs')).jobs.find((j: any) => j.kind === 'auto');
    assert.equal(job.status, 'done', job.error);
    const { clips } = await get('/api/clips');
    assert.equal(clips.filter((c: any) => !c.manual).length, 2);
    assert.equal(clips.filter((c: any) => c.manual).length, 2);
    const { recordings } = await get('/api/recordings');
    assert.equal(recordings[0].clipCount, 4);
  });

  it('reports a clip that starts after the recording ends as a failed job with a clear reason', async () => {
    const res = await post('/api/manual', { recording: REC, startSec: 500, endSec: 510 });
    assert.equal(res.status, 200);
    await d.idle();
    const job = (await get('/api/jobs')).jobs.find((j: any) => j.title.includes('500.0s'));
    assert.equal(job.status, 'failed');
    assert.match(job.error, /after the end of the recording/);
  });

  it('checks audio and explains the result', async () => {
    await post('/api/audio-check', { recording: REC });
    await d.idle();
    const job = (await get('/api/jobs')).jobs.find((j: any) => j.kind === 'audio');
    assert.equal(job.status, 'done', job.error);
    assert.match(job.message, /No problems found/);
  });
});
