import { strict as assert } from 'node:assert';
import { before, describe, it } from 'node:test';
import { promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { ffmpegBin, ffprobeBin, run } from '../exec';
import { analyzeRecording, audioPeakSignals, detectClips, fromWhisperSegments, loudnessStats, parseRms, parseSceneTimes, renderClip, saveMarkers, transcriptSignals } from '../index';
import type { Signal } from '../types';

// Loud bursts + red screen flashes at these times (seconds) in a 60 s synthetic recording.
const BURSTS: Array<[number, number]> = [[15, 16.5], [33, 34], [48, 49.5]];
let dir: string;
let video: string;

async function makeSyntheticRecording(file: string) {
  const when = BURSTS.map(([a, b]) => `between(t,${a},${b})`).join('+');
  const r = await run(ffmpegBin(), [
    '-y', '-hide_banner', '-loglevel', 'error',
    '-f', 'lavfi', '-i', `color=c=blue:s=640x360:r=30:d=60,drawbox=x=0:y=0:w=iw:h=ih:color=red:t=fill:enable='${when}'`,
    '-f', 'lavfi', '-i', `aevalsrc='0.02*sin(2*PI*220*t)+0.01*(random(0)-0.5)+0.6*sin(2*PI*440*t)*(${when})':s=48000:d=60`,
    '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'aac', '-shortest', file,
  ]);
  assert.equal(r.code, 0, r.stderr);
}

before(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'clipping-'));
  video = path.join(dir, 'rec.mp4');
  await makeSyntheticRecording(video);
});

describe('parsers', () => {
  it('parses ametadata output', () => {
    const s = parseRms('frame:0 pts:0 pts_time:0\nlavfi.astats.Overall.RMS_level=-20.5\nframe:1 pts:16000 pts_time:1\nlavfi.astats.Overall.RMS_level=-inf\n');
    assert.deepEqual(s, [{ timeSec: 0.5, db: -20.5 }, { timeSec: 1.5, db: -90 }]);
  });
  it('parses showinfo output', () => {
    const t = parseSceneTimes('[Parsed_showinfo_3 @ 0x1] n: 0 pts: 30 pts_time:15 duration: 1\n[other] pts_time:99\n');
    assert.deepEqual(t, [15]);
  });
});

describe('detectClips (pure)', () => {
  it('ignores scene-only activity when a strong signal is required', () => {
    const scenes: Signal[] = [10, 12, 14, 30].map((t) => ({ kind: 'scene', timeSec: t, strength: 1 }));
    assert.equal(detectClips(scenes, 100).length, 0);
  });
  it('can use scene-only activity when allowed', () => {
    const scenes: Signal[] = [10, 12, 14].map((t) => ({ kind: 'scene', timeSec: t, strength: 1 }));
    assert.equal(detectClips(scenes, 100, { requireStrongSignal: false }).length, 1);
  });
  it('keeps clips inside the recording and within min/max length', () => {
    const sig: Signal[] = [{ kind: 'marker', timeSec: 1, strength: 1 }, { kind: 'marker', timeSec: 98, strength: 1 }];
    const clips = detectClips(sig, 100);
    assert.equal(clips.length, 2);
    for (const c of clips) {
      assert.ok(c.startSec >= 0 && c.endSec <= 100);
      assert.ok(c.durationSec >= 12 && c.durationSec <= 45);
    }
  });
  it('caps long chains of loud moments at the max length', () => {
    const sig: Signal[] = Array.from({ length: 30 }, (_, i) => ({ kind: 'audio', timeSec: 10 + i * 5, strength: 0.5 }));
    const [c] = detectClips(sig, 300, { maxClips: 1 });
    assert.ok(c.durationSec <= 45);
  });
  it('does not return clips that overlap each other', () => {
    const sig: Signal[] = [{ kind: 'marker', timeSec: 20, strength: 1 }, { kind: 'marker', timeSec: 26, strength: 1 }];
    // 6 s apart > clusterGap 5 s, so two clusters, but their windows overlap by half
    const clips = detectClips(sig, 200, { clusterGapSec: 5 });
    assert.equal(clips.length, 1);
  });
  it('keeps two clips that only touch at the edge', () => {
    const sig: Signal[] = [{ kind: 'marker', timeSec: 20, strength: 1 }, { kind: 'marker', timeSec: 32, strength: 1 }];
    assert.equal(detectClips(sig, 200, { clusterGapSec: 5 }).length, 2);
  });
  it('flat audio produces no peaks', () => {
    const flat = Array.from({ length: 60 }, (_, i) => ({ timeSec: i + 0.5, db: -30 }));
    assert.equal(audioPeakSignals(flat).length, 0);
  });
});

describe('end to end on a synthetic recording', () => {
  it('finds the three loud + flashing moments', async () => {
    const { candidates, durationSec } = await analyzeRecording(video);
    assert.ok(Math.abs(durationSec - 60) < 1);
    assert.equal(candidates.length, 3, JSON.stringify(candidates.map((c) => [c.startSec, c.endSec, c.score])));
    for (const [a, b] of BURSTS) {
      const hit = candidates.find((c) => c.startSec <= a && c.endSec >= b);
      assert.ok(hit, `no clip covers ${a}-${b}`);
      assert.ok(hit!.kinds.includes('audio') && hit!.kinds.includes('scene'));
    }
  });

  it('puts a marker-only moment into the results', async () => {
    await saveMarkers(video, [{ timeSec: 40, label: 'my highlight' }]);
    const { candidates } = await analyzeRecording(video);
    const m = candidates.find((c) => c.startSec <= 40 && c.endSec >= 40);
    assert.ok(m, 'marker moment missing');
    assert.ok(m!.kinds.includes('marker'));
    await fs.rm(`${video}.markers.json`);
  });

  it('renders a vertical 1080x1920 clip with audio and a thumbnail', async () => {
    const { candidates } = await analyzeRecording(video);
    const out = await renderClip(video, candidates[0], { outDir: path.join(dir, 'out'), encoder: 'libx264' });
    const probe = await run(ffprobeBin(), ['-v', 'error', '-show_entries', 'stream=codec_type,width,height', '-show_entries', 'format=duration', '-of', 'json', out.file]);
    const j = JSON.parse(probe.stdout);
    const v = j.streams.find((s: any) => s.codec_type === 'video');
    assert.equal(v.width, 1080);
    assert.equal(v.height, 1920);
    assert.ok(j.streams.some((s: any) => s.codec_type === 'audio'));
    assert.ok(Math.abs(parseFloat(j.format.duration) - candidates[0].durationSec) < 1);
    assert.ok((await fs.stat(out.thumbnail)).size > 0);
  });

  it("'auto' encoder falls back to software when QuickSync is unavailable", async () => {
    const { candidates } = await analyzeRecording(video);
    const out = await renderClip(video, candidates[0], { outDir: path.join(dir, 'out-auto'), encoder: 'auto', vertical: false });
    assert.ok(['h264_qsv', 'libx264'].includes(out.encoderUsed));
    assert.ok((await fs.stat(out.file)).size > 0);
  });
});

describe('transcript signals', () => {
  const seg = (text: string, startSec = 10, endSec = 12) => ({ startSec, endSec, text });
  it('picks up reaction words, ignores calm talk', () => {
    const out = transcriptSignals([seg('okay now we go to the next mission'), seg('oh my god no way!!')]);
    assert.equal(out.length, 1);
    assert.equal(out[0].kind, 'speech');
    assert.equal(out[0].timeSec, 11);
  });
  it('matches whole words only', () => {
    assert.equal(transcriptSignals([seg('we had brunch at the crashed pier')], { minStrength: 0.1 }).length, 0);
  });
  it('understands Roman Urdu and Urdu script', () => {
    assert.equal(transcriptSignals([seg('arre yaar bach gaya!')]).length, 1);
    assert.equal(transcriptSignals([seg('یا اللہ بھاگو!')]).length, 1);
  });
  it('converts Whisper segments', () => {
    assert.deepEqual(fromWhisperSegments([{ start: 1, end: 2, text: 'hi' }]), [{ startSec: 1, endSec: 2, text: 'hi' }]);
  });
  it('a transcript reaction alone can make a clip', () => {
    const sig = transcriptSignals([seg('oh my god no way!!', 50, 52)]);
    assert.equal(detectClips(sig, 100).length, 1);
  });
});

describe('loudness stats', () => {
  it('threshold sits above the median and respects the absolute floor', () => {
    const quiet = Array.from({ length: 30 }, (_, i) => ({ timeSec: i + 0.5, db: -70 + (i % 3) }));
    const st = loudnessStats(quiet);
    assert.ok(st.thresholdDb >= -45);
    const normal = Array.from({ length: 30 }, (_, i) => ({ timeSec: i + 0.5, db: -25 + (i % 3) }));
    const st2 = loudnessStats(normal);
    assert.ok(st2.thresholdDb > st2.medianDb);
  });
});

describe('two audio tracks (game + mic)', () => {
  let twoTrack: string;
  before(async () => {
    twoTrack = path.join(dir, 'two-track.mkv');
    const r = await run(ffmpegBin(), [
      '-y', '-hide_banner', '-loglevel', 'error',
      '-f', 'lavfi', '-i', 'color=c=blue:s=320x180:r=30:d=60',
      '-f', 'lavfi', '-i', "aevalsrc='0.02*sin(2*PI*220*t)+0.01*(random(0)-0.5)':s=48000:d=60",
      '-f', 'lavfi', '-i', "aevalsrc='0.005*(random(0)-0.5)+0.5*sin(2*PI*600*t)*between(t,40,41.5)':s=48000:d=60",
      '-map', '0:v', '-map', '1:a', '-map', '2:a',
      '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'aac', '-shortest', twoTrack,
    ]);
    assert.equal(r.code, 0, r.stderr);
  });

  it('finds nothing on the game track alone', async () => {
    const { candidates } = await analyzeRecording(twoTrack);
    assert.equal(candidates.length, 0);
  });

  it('finds your reaction on the mic track', async () => {
    const { candidates, audioStats } = await analyzeRecording(twoTrack, { micStream: 1 });
    const hit = candidates.find((c) => c.startSec <= 40 && c.endSec >= 41.5);
    assert.ok(hit, JSON.stringify(candidates));
    assert.ok(hit!.kinds.includes('speech'));
    assert.ok(audioStats.mic && audioStats.game);
  });

  it('warns instead of failing when the mic track does not exist', async () => {
    const { warnings } = await analyzeRecording(twoTrack, { micStream: 5 });
    assert.ok(warnings.some((w) => w.includes('Mic track 5')));
  });

  it('can return the loudness series for tuning', async () => {
    const { series } = await analyzeRecording(twoTrack, { micStream: 1, includeSeries: true });
    assert.ok(series?.game && series.game.length >= 59);
    assert.ok(series?.mic && series.mic.length >= 59);
  });

  it('uses transcript reactions as an extra signal', async () => {
    const { candidates } = await analyzeRecording(twoTrack, {
      transcript: [{ startSec: 20, endSec: 22, text: 'oh my god no way!!' }],
    });
    assert.ok(candidates.some((c) => c.startSec <= 21 && c.endSec >= 21));
  });
});
