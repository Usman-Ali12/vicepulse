import { strict as assert } from 'node:assert';
import { after, before, describe, it } from 'node:test';
import { promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { convertLiveMarkers, recordingStartMs } from '../../clipping/live-markers';
import { startDashboard, Dashboard } from '../server';
import { DASHBOARD_SCRIPT, MARK_SCRIPT } from '../page';

describe('live markers', () => {
  it('reads the start time from an OBS file name, with a space or an underscore', () => {
    const want = new Date(2026, 11, 18, 5, 36, 43).getTime();
    assert.equal(recordingStartMs('D:/x/2026-12-18 05-36-43.mkv', 99, 0), want);
    assert.equal(recordingStartMs('/up/2026-12-18_05-36-43_1.mkv', 99, 0), want);
  });
  it('falls back to the time the file was last written', () => {
    assert.equal(recordingStartMs('rec.mkv', 100, 500_000), 400_000);
  });
  it('turns phone taps into recording time and drops taps from other recordings', () => {
    const start = Date.parse('2026-12-18T00:00:00Z');
    const out = convertLiveMarkers(
      [{ at: '2026-12-18T00:00:12.500Z' }, { at: '2026-12-18T00:00:50Z', label: 'x' }, { at: '2026-12-18T05:00:00Z' }, { at: 'nonsense' }],
      start, 60,
    );
    assert.deepEqual(out.map((m) => m.timeSec), [12.5, 50]);
  });
  it('keeps a tap just before the start or just after the end', () => {
    const start = Date.parse('2026-12-18T00:00:00Z');
    const out = convertLiveMarkers([{ at: '2026-12-17T23:59:59Z' }, { at: '2026-12-18T00:01:01Z' }], start, 60);
    assert.deepEqual(out.map((m) => m.timeSec), [0, 60]);
  });
});

describe('page scripts', () => {
  it('are valid JavaScript', () => {
    assert.doesNotThrow(() => new Function(DASHBOARD_SCRIPT));
    assert.doesNotThrow(() => new Function(MARK_SCRIPT));
  });
});

describe('dashboard server', () => {
  let root: string;
  let d: Dashboard;
  const H = { 'X-VicePulse': '1', 'Content-Type': 'application/json' };
  const post = (p: string, body: unknown = {}, base = () => d.localUrl) => fetch(new URL(p, base()), { method: 'POST', headers: H, body: JSON.stringify(body) });

  before(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'dash-'));
    await fs.mkdir(path.join(root, 'session1'));
    await fs.writeFile(path.join(root, 'session1', 'a_clip01.mp4'), Buffer.from('0123456789'));
    await fs.writeFile(path.join(root, 'session1', 'a_clip01.jpg'), Buffer.from('jpg'));
    await fs.writeFile(
      path.join(root, 'session1', 'clips.json'),
      JSON.stringify({
        recording: 'D:\\x\\a.mkv',
        rendered: [
          { candidate: { rank: 1, startSec: 4, endSec: 16, score: 2.5, kinds: ['audio'], confidence: 'low' }, file: 'D:\\somewhere\\a_clip01.mp4', thumbnail: 'D:/somewhere/a_clip01.jpg', hook: 'یہ دیکھو!' },
          { candidate: { rank: 2 }, file: 'a_missing.mp4' },
        ],
      }),
    );
    await fs.writeFile(path.join(root, 'secret.mp4'), 'top secret');
    d = await startDashboard({ root: path.join(root, 'session1', '..'), port: 0 });
  });
  after(() => d.close());

  it('serves the pages', async () => {
    assert.match(await (await fetch(d.localUrl)).text(), /VicePulse/);
    assert.match(await (await fetch(new URL('/mark', d.localUrl))).text(), /MARK/);
  });

  it('lists rendered clips that exist, using the files next to clips.json', async () => {
    const { clips } = await (await fetch(new URL('/api/clips', d.localUrl))).json();
    assert.equal(clips.length, 1);
    assert.equal(clips[0].id, 'session1/a_clip01.mp4');
    assert.equal(clips[0].confidence, 'low');
    assert.equal(clips[0].decision, 'pending');
    assert.equal(clips[0].hook, 'یہ دیکھو!');
  });

  it('saves approve and reject choices', async () => {
    assert.equal((await post('/api/decision', { id: 'session1/a_clip01.mp4', decision: 'approved' })).status, 200);
    const { clips } = await (await fetch(new URL('/api/clips', d.localUrl))).json();
    assert.equal(clips[0].decision, 'approved');
    assert.match(await fs.readFile(path.join(root, 'session1', 'decisions.json'), 'utf8'), /approved/);
    assert.equal((await post('/api/decision', { id: 'session1/a_clip01.mp4', decision: 'maybe' })).status, 400);
  });

  it('refuses requests that could come from another website, or leave the folder', async () => {
    const noHeader = await fetch(new URL('/api/mark', d.localUrl), { method: 'POST' });
    assert.equal(noHeader.status, 403);
    assert.equal((await post('/api/decision', { id: '../../etc/passwd', decision: 'approved' })).status, 400);
    assert.equal((await fetch(new URL('/media?p=' + encodeURIComponent('../secret.mp4'), d.localUrl))).status, 403);
    assert.equal((await fetch(new URL('/media?p=' + encodeURIComponent('session1/clips.json'), d.localUrl))).status, 403);
  });

  it('streams video with range support so seeking works', async () => {
    const full = await fetch(new URL('/media?p=session1%2Fa_clip01.mp4', d.localUrl));
    assert.equal(full.status, 200);
    assert.equal(await full.text(), '0123456789');
    const part = await fetch(new URL('/media?p=session1%2Fa_clip01.mp4', d.localUrl), { headers: { Range: 'bytes=2-5' } });
    assert.equal(part.status, 206);
    assert.equal(part.headers.get('content-range'), 'bytes 2-5/10');
    assert.equal(await part.text(), '2345');
  });

  it('records phone taps and can undo the last one', async () => {
    const a = await (await post('/api/mark')).json();
    const b = await (await post('/api/mark')).json();
    assert.equal(a.count, 1);
    assert.equal(b.count, 2);
    const undone = await (await post('/api/mark/undo')).json();
    assert.equal(undone.count, 1);
    const saved = JSON.parse(await fs.readFile(path.join(root, 'live-markers.json'), 'utf8'));
    assert.equal(saved.length, 1);
    assert.ok(!Number.isNaN(Date.parse(saved[0].at)));
  });

  it('needs the access code when opened to the phone', async () => {
    const lan = await startDashboard({ root, port: 0, lan: true });
    try {
      const local = (p: string) => `http://127.0.0.1:${lan.port}${p}`;
      assert.equal((await fetch(local('/api/clips'))).status, 401);
      const ok = await fetch(local(`/api/clips?t=${lan.token}`));
      assert.equal(ok.status, 200);
      const cookie = ok.headers.get('set-cookie')!.split(';')[0];
      assert.equal((await fetch(local('/api/clips'), { headers: { cookie } })).status, 200);
      assert.equal((await fetch(local('/api/clips?t=wrong'))).status, 401);
    } finally {
      await lan.close();
    }
  });
});
