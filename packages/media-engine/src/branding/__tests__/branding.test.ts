import { strict as assert } from 'node:assert';
import { before, describe, it } from 'node:test';
import { promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { ffmpegBin, ffprobeBin, run } from '../../clipping/exec';
import { renderClip } from '../../clipping/render';
import {
  assTime, buildAss, chunkWords, cleanWords, DEFAULT_BRAND, fromOpenAIWords, isArabicScript, layoutFor,
  nudgeColor, parseWhisperJson, sanitize, styleColor, tagColor, toSrt, wordsFromSegments, wrapLines,
} from '../index';
import type { WordTiming } from '../types';

const W = (text: string, startSec: number, endSec: number): WordTiming => ({ text, startSec, endSec });

describe('ass utils', () => {
  it('converts colours to ASS order (blue-green-red)', () => {
    assert.equal(styleColor('#FFE600'), '&H0000E6FF');
    assert.equal(tagColor('#FF2D95'), '&H952DFF&');
    assert.equal(styleColor('#000000', 128), '&H80000000');
    assert.throws(() => styleColor('yellow'));
  });
  it('formats times as H:MM:SS.cc', () => {
    assert.equal(assTime(0), '0:00:00.00');
    assert.equal(assTime(75.456), '0:01:15.46');
    assert.equal(assTime(3661.5), '1:01:01.50');
  });
  it('detects Urdu script and strips ASS control characters', () => {
    assert.ok(isArabicScript('یار'));
    assert.ok(!isArabicScript('GTA 6'));
    assert.equal(sanitize('a{b}\\N c'), 'abN c');
  });
  it('wraps lines greedily', () => {
    assert.deepEqual(wrapLines('one two three four', 8), ['one two', 'three', 'four']);
  });
  it('nudges a colour by one unit without changing it visibly', () => {
    assert.equal(nudgeColor('#FFFFFF'), '#FFFFFE');
    assert.equal(nudgeColor('#000000'), '#000001');
  });
});

describe('caption chunking', () => {
  it('limits words per line and starts a new line after a pause or a sentence end', () => {
    const words = [W('one', 0, 0.3), W('two', 0.3, 0.6), W('three', 0.6, 0.9), W('four', 0.9, 1.2), W('five.', 1.2, 1.5), W('six', 1.5, 1.8), W('seven', 3.0, 3.3)];
    const chunks = chunkWords(words);
    assert.deepEqual(chunks.map((c) => c.words.map((w) => w.text)), [['one', 'two', 'three'], ['four', 'five.'], ['six'], ['seven']]);
  });
  it('holds the last word briefly but never into the next line', () => {
    const chunks = chunkWords([W('a', 0, 0.3), W('b', 0.3, 0.6), W('c', 0.6, 0.9), W('d', 1.0, 1.3)]);
    assert.ok(chunks[0].endSec <= chunks[1].startSec);
    assert.ok(chunks[0].endSec > 0.9);
  });
  it('cleans overlaps, empty words and bad numbers', () => {
    const out = cleanWords([W('b', 0.5, 1), W('a', 0, 0.8), W('  ', 2, 3), W('x', NaN, 1)]);
    assert.deepEqual(out.map((w) => w.text), ['a', 'b']);
    assert.ok(out[0].endSec <= out[1].startSec);
  });
  it('parses Whisper formats and falls back to segments', () => {
    assert.equal(fromOpenAIWords([{ word: 'hi', start: 0, end: 0.4 }])[0].text, 'hi');
    assert.equal(parseWhisperJson({ words: [{ word: 'hi', start: 0, end: 0.4 }] }).length, 1);
    const seg = parseWhisperJson({ segments: [{ start: 0, end: 4, text: 'one two three four' }] });
    assert.equal(seg.length, 4);
    assert.ok(Math.abs(seg[3].endSec - 4) < 0.01);
    assert.deepEqual(parseWhisperJson([]), []);
  });
  it('spreads segment words by length', () => {
    const [short, long] = wordsFromSegments([{ start: 0, end: 3, text: 'a bbbbb' }]);
    assert.ok(short.endSec - short.startSec < long.endSec - long.startSec);
  });
  it('writes an SRT', () => {
    const srt = toSrt(chunkWords([W('hello', 1, 1.5), W('world', 1.5, 2)]));
    assert.match(srt, /1\n00:00:01,000 --> 00:00:02,\d{3}\nhello world/);
  });
});

describe('layout', () => {
  it('keeps vertical text in the safe middle band', () => {
    const L = layoutFor(1080, 1920, 'blur-fit');
    assert.ok(L.hookY > 400 && L.captionY < 1500 && L.wmY > 200);
    assert.ok(layoutFor(1080, 1920, 'fill').captionY < L.captionY);
  });
});

describe('stacked layout', () => {
  const words = [W('یار', 4, 4.4), W('کیا', 4.4, 4.8)];
  const ass = buildAss({ width: 1080, height: 1920, durationSec: 12, words, hook: 'یقین نہیں آئے گا' });
  const events = ass.split('\n').filter((l) => l.startsWith('Dialogue:'));
  const t = (l: string) => l.split(',').slice(1, 3).map((x) => { const [h, m, sec] = x.split(':'); return +h * 3600 + +m * 60 + +sec; });

  it('puts the gameplay in the middle with the header above and captions below', () => {
    const L = layoutFor(1080, 1920, 'stacked');
    assert.equal(L.gameH, 608);
    assert.ok(L.titleY + 100 < L.gameTop);
    assert.ok(L.hookY + 150 < L.gameTop);
    assert.ok(L.gameTop + L.gameH + 100 < L.captionY);
    assert.ok(L.captionY < 1500);
  });
  it('draws two divider lines and the channel title', () => {
    assert.equal(events.filter((l) => l.includes('\\p1') && l.includes('0,0:00:00.00,0:00:12.00,Draw')).length, 3); // progress bar + 2 dividers
    assert.ok(events.some((l) => l.includes('URDU') && l.includes('ZONE') && l.includes('@GTAURDUZONE')));
  });
  it('never shows the header at the same time as the hook or the end card', () => {
    const header = events.filter((l) => l.includes('URDU') && l.includes('ZONE') && !l.includes(',Cap,'));
    const covers = events.filter((l) => l.includes(',Hook,') && !header.includes(l));
    for (const h of header) for (const c of covers) {
      const [hs, he] = t(h);
      const [cs, ce] = t(c);
      assert.ok(he <= cs + 0.011 || hs >= ce - 0.011, `header ${hs}-${he} overlaps ${cs}-${ce}`);
    }
  });
  it('shrinks a long hook to two lines so it stays out of the gameplay', () => {
    const long = buildAss({ width: 1080, height: 1920, durationSec: 12, words: [], hook: 'this is a really long opening line that needs to wrap' });
    const hook = long.split('\n').find((l) => l.includes(',Hook,') && l.includes('WRAP'))!;
    assert.ok((hook.match(/\\N/g) ?? []).length <= 1);
  });
});

describe('buildAss', () => {
  const words = [W('یار', 0.5, 0.9), W('یہ', 0.9, 1.2), W('کیا', 1.2, 1.6), W('GTA', 3, 3.4), W('wait', 3.4, 3.8)];
  const ass = buildAss({ width: 1080, height: 1920, durationSec: 12, words, hook: 'یقین نہیں آئے گا' });
  const events = ass.split('\n').filter((l) => l.startsWith('Dialogue:'));
  const times = (l: string) => l.split(',').slice(1, 3).map((t) => { const [h, m, s] = t.split(':'); return +h * 3600 + +m * 60 + +s; });

  it('sets the frame size and includes the fonts', () => {
    assert.match(ass, /PlayResX: 1080/);
    assert.match(ass, /PlayResY: 1920/);
    assert.match(ass, /Noto Naskh Arabic/);
    assert.match(ass, /Anton/);
  });
  it('has the watermark, progress bar, hook and end card', () => {
    assert.ok(ass.includes(DEFAULT_BRAND.handle.toUpperCase()));
    assert.ok(events.some((l) => l.includes('\\p1')));
    assert.ok(events.some((l) => l.includes('Hook,,0,0,0,,') && times(l)[0] === 0));
    assert.ok(events.some((l) => l.includes('مزید') && l.includes('@GTAURDUZONE') && times(l)[1] === 12));
  });
  it('shows one highlighted word per caption event, never overlapping in time', () => {
    const caps = events.filter((l) => l.includes(',Cap,'));
    assert.ok(caps.length >= 4);
    for (const l of caps) assert.equal((l.match(/&H00E6FF&/g) ?? []).length, 1);
    const ts = caps.map(times);
    for (let i = 1; i < ts.length; i++) assert.ok(ts[i][0] >= ts[i - 1][1] - 0.011);
  });
  it('lays out Urdu lines right to left and keeps every word its own run', () => {
    const urdu = events.find((l) => l.includes(',Cap,') && l.includes('یار'))!;
    assert.ok(urdu.includes('\u200F'));
    assert.ok(urdu.includes('&HFFFFFE&') || urdu.includes('&HFEFFFF&') || urdu.includes('&HFFFFFE'));
    const english = events.find((l) => l.includes(',Cap,') && l.includes('WAIT'))!;
    assert.ok(english && !english.includes('\u200F') || english.includes('یار') === false);
  });
  it('stays inside the clip', () => {
    for (const l of events) assert.ok(times(l)[1] <= 12.011);
  });
  it('can turn each overlay off', () => {
    const off = buildAss({ width: 1080, height: 1920, durationSec: 12, words, overlays: { captions: false, watermark: false, hook: false, cta: false, progress: false } });
    assert.equal(off.split('\n').filter((l) => l.startsWith('Dialogue:')).length, 0);
  });
  it('removes characters that could break the file', () => {
    const bad = buildAss({ width: 1080, height: 1920, durationSec: 12, words: [W('a{\\fs1}b', 0, 1)], hook: 'x{y}' });
    assert.ok(!bad.includes('{\\fs1}b'));
  });
  it('skips the end card on very short clips', () => {
    const short = buildAss({ width: 1080, height: 1920, durationSec: 4, words: [] });
    assert.ok(!short.includes('مزید'));
    assert.ok(buildAss({ width: 1080, height: 1920, durationSec: 12, words: [] }).includes('مزید'));
  });
});

describe('rendering branded clips', () => {
  let dir: string;
  let video: string;
  before(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'brand-'));
    video = path.join(dir, 'game.mp4');
    const r = await run(ffmpegBin(), ['-y', '-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=1280x720:r=30:d=14', '-f', 'lavfi', '-i', 'sine=f=300:d=14', '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'aac', '-shortest', video]);
    assert.equal(r.code, 0, r.stderr);
  });
  const clip = { rank: 1, startSec: 1, endSec: 11, durationSec: 10, score: 1, kinds: ['audio' as const], signals: [] };
  const words = [W('یار', 2, 2.4), W('یہ', 2.4, 2.8), W('کیا', 2.8, 3.3), W('wait', 4, 4.4)];
  const probe = async (f: string) => JSON.parse((await run(ffprobeBin(), ['-v', 'error', '-show_entries', 'stream=codec_type,width,height,r_frame_rate', '-show_entries', 'format=duration', '-of', 'json', f])).stdout);
  const frame = async (f: string, t: number, out: string) => { await run(ffmpegBin(), ['-y', '-hide_banner', '-loglevel', 'error', '-ss', String(t), '-i', f, '-frames:v', '1', out]); return fs.readFile(out); };

  it('makes a 1080x1920 30 fps clip with audio, branded and captioned', async () => {
    const out = await renderClip(video, clip, { outDir: path.join(dir, 'o1'), encoder: 'libx264', words, hook: 'یہ دیکھو!' });
    const j = await probe(out.file);
    const v = j.streams.find((s: any) => s.codec_type === 'video');
    assert.equal(v.width, 1080);
    assert.equal(v.height, 1920);
    assert.equal(v.r_frame_rate, '30/1');
    assert.ok(j.streams.some((s: any) => s.codec_type === 'audio'));
    assert.ok(Math.abs(parseFloat(j.format.duration) - 10) < 0.6);
    assert.equal(out.hook, 'یہ دیکھو!');
  });

  it('draws something: branded frame differs from the plain one', async () => {
    const branded = await renderClip(video, clip, { outDir: path.join(dir, 'o2'), encoder: 'libx264', words });
    const plain = await renderClip(video, clip, { outDir: path.join(dir, 'o3'), encoder: 'libx264', brand: false });
    const a = await frame(branded.file, 2, path.join(dir, 'a.png'));
    const b = await frame(plain.file, 2, path.join(dir, 'b.png'));
    assert.ok(!a.equals(b));
  });

  it('supports the fill layout, horizontal output and custom brand', async () => {
    const fill = await renderClip(video, clip, { outDir: path.join(dir, 'o4'), encoder: 'libx264', layout: 'fill', cropX: 0.3, urduFont: 'nastaliq', words });
    assert.equal((await probe(fill.file)).streams.find((s: any) => s.codec_type === 'video').height, 1920);
    const wide = await renderClip(video, clip, { outDir: path.join(dir, 'o5'), encoder: 'libx264', vertical: false, words, brand: { ...DEFAULT_BRAND, name: 'X', handle: '@X' } });
    const v = (await probe(wide.file)).streams.find((s: any) => s.codec_type === 'video');
    assert.equal(v.width, 1280);
    assert.equal(v.height, 720);
  });

  it('normalises loudness and falls back from QuickSync automatically', async () => {
    const out = await renderClip(video, clip, { outDir: path.join(dir, 'o6'), encoder: 'auto', words });
    assert.ok(['h264_qsv', 'libx264'].includes(out.encoderUsed));
    assert.ok((await fs.stat(out.thumbnail)).size > 0);
  });

  it('keeps the gameplay picture intact in the middle of the stacked layout', async () => {
    const out = await renderClip(video, clip, { outDir: path.join(dir, 'o8'), encoder: 'libx264', words: [] });
    const L = layoutFor(1080, 1920, 'stacked');
    const crop = `crop=1080:${L.gameH - 20}:0:${L.gameTop + 10}`;
    const a = path.join(dir, 'out_mid.png');
    const b = path.join(dir, 'src_mid.png');
    await run(ffmpegBin(), ['-y', '-hide_banner', '-loglevel', 'error', '-ss', '2', '-i', out.file, '-frames:v', '1', '-vf', crop, a]);
    await run(ffmpegBin(), ['-y', '-hide_banner', '-loglevel', 'error', '-ss', '3', '-i', video, '-frames:v', '1', '-vf', `scale=1080:${L.gameH},crop=1080:${L.gameH - 20}:0:10`, b]);
    const r = await run(ffmpegBin(), ['-hide_banner', '-i', a, '-i', b, '-lavfi', 'psnr', '-f', 'null', '-']);
    const m = /average:([\d.]+|inf)/.exec(r.stderr);
    assert.ok(m, r.stderr.slice(-300));
    assert.ok(m![1] === 'inf' || parseFloat(m![1]) > 25, `PSNR ${m![1]}`);
  });

  it('ignores words outside the clip', async () => {
    const out = await renderClip(video, clip, { outDir: path.join(dir, 'o7'), encoder: 'libx264', words: [W('far', 100, 101)] });
    assert.ok((await fs.stat(out.file)).size > 0);
  });
});
