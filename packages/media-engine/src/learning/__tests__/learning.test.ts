import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import { DEFAULT_DETECT_OPTIONS } from '../../clipping';
import { bestPostingHours, learnWeights, performance, PublishedClip } from '../index';

const clip = (i: number, kinds: PublishedClip['kinds'], views: number, pct: number, iso = '2026-12-01T14:00:00Z'): PublishedClip => ({
  id: `c${i}`, kinds, publishedAt: new Date(iso), views, avgViewedPct: pct,
});

describe('performance', () => {
  it('rewards more views and more of the clip watched', () => {
    assert.ok(performance(clip(1, [], 10000, 0.8)) > performance(clip(2, [], 1000, 0.8)));
    assert.ok(performance(clip(1, [], 1000, 0.9)) > performance(clip(2, [], 1000, 0.3)));
    assert.equal(performance(clip(3, [], 0, 0.9)), 0);
  });
});

describe('learnWeights', () => {
  it('raises the weight of signals behind better clips, lowers the others', () => {
    const history = [
      ...Array.from({ length: 6 }, (_, i) => clip(i, ['marker', 'audio'], 20000, 0.8)),
      ...Array.from({ length: 6 }, (_, i) => clip(10 + i, ['scene', 'audio'], 500, 0.4)),
    ];
    const r = learnWeights(history);
    assert.ok(r.weights.marker > DEFAULT_DETECT_OPTIONS.weights.marker);
    assert.ok(r.weights.scene < DEFAULT_DETECT_OPTIONS.weights.scene);
  });

  it('changes nothing until there is enough data', () => {
    const history = Array.from({ length: 3 }, (_, i) => clip(i, ['marker'], 50000, 0.9));
    const r = learnWeights(history);
    assert.deepEqual(r.weights, DEFAULT_DETECT_OPTIONS.weights);
    assert.ok(r.details.every((d) => !d.changed));
  });

  it('keeps weights within the cap', () => {
    const history = [
      ...Array.from({ length: 6 }, (_, i) => clip(i, ['marker'], 1_000_000, 1)),
      ...Array.from({ length: 60 }, (_, i) => clip(100 + i, ['audio'], 1, 0.01)),
    ];
    const r = learnWeights(history, DEFAULT_DETECT_OPTIONS.weights, { rate: 1 });
    assert.ok(r.weights.marker <= DEFAULT_DETECT_OPTIONS.weights.marker * 2);
    assert.ok(r.weights.audio >= DEFAULT_DETECT_OPTIONS.weights.audio / 2);
  });

  it('handles an empty history', () => {
    assert.deepEqual(learnWeights([]).weights, DEFAULT_DETECT_OPTIONS.weights);
  });
});

describe('bestPostingHours', () => {
  it('finds the local hour that performs best and ignores thin data', () => {
    // 14:00 UTC = 19:00 in Karachi, 08:00 UTC = 13:00 in Karachi
    const history = [
      ...Array.from({ length: 4 }, (_, i) => clip(i, ['audio'], 9000, 0.7, '2026-12-01T14:00:00Z')),
      ...Array.from({ length: 4 }, (_, i) => clip(10 + i, ['audio'], 900, 0.5, '2026-12-02T08:00:00Z')),
      clip(99, ['audio'], 999999, 1, '2026-12-03T02:00:00Z'), // only one upload that hour, ignored
    ];
    const hours = bestPostingHours(history);
    assert.equal(hours[0].hour, 19);
    assert.deepEqual(hours.map((h) => h.hour), [19, 13]);
  });
});
