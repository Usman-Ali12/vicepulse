import { test } from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { ffmpegBin, run } from '../../clipping/exec';
import type { ClipCandidate } from '../../clipping/types';
import { judgeCandidates, parseVerdict } from '../judge';

const clip = (rank: number, startSec: number, kinds: ClipCandidate['kinds'] = ['audio']): ClipCandidate => ({ rank, startSec, endSec: startSec + 2, durationSec: 2, score: 1, kinds, signals: [] });
const reply = (score: number) => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify({ score, hook: 'دیکھو', title: 't', reason: 'r' }) }] } }] }));

async function video(): Promise<string> {
  const f = path.join(await fs.mkdtemp(path.join(os.tmpdir(), 'vp-j-')), 'a.mp4');
  await run(ffmpegBin(), ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=size=320x180:rate=10:duration=8', '-f', 'lavfi', '-i', 'sine=duration=8', '-shortest', '-pix_fmt', 'yuv420p', f]);
  return f;
}

test('parseVerdict clamps the score and accepts fenced JSON', () => {
  assert.equal(parseVerdict('```json\n{"score": 14}\n```').score, 10);
  assert.throws(() => parseVerdict('{"hook":"x"}'));
});

test('AI score reorders clips, marked moments stay, and a failure keeps the old order', async () => {
  const f = await video();
  const scores = [2, 9, 1];
  let i = 0;
  const fake = (async () => reply(scores[i++])) as typeof fetch;
  const list = [clip(1, 0), clip(2, 2), clip(3, 4, ['marker'])];
  const out = await judgeCandidates(f, list, 2, { apiKey: 'k', fetchFn: fake });
  assert.deepEqual(out.candidates.map((c) => c.startSec), [4, 2]);
  assert.deepEqual(out.candidates.map((c) => c.rank), [1, 2]);

  const broken = (async () => new Response('nope', { status: 400 })) as typeof fetch;
  const kept = await judgeCandidates(f, list, 2, { apiKey: 'k', fetchFn: broken });
  assert.deepEqual(kept.candidates.map((c) => c.startSec), [4, 0]);
  assert.match(kept.warnings[0], /AI error 400/);
});
