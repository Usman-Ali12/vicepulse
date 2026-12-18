import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import { checkClip, ClipDraft, planSchedule } from '../index';

const clip = (over: Partial<ClipDraft> = {}): ClipDraft => ({
  id: 'c1', game: 'Some Racing Game', title: 'Crazy last-lap overtake', description: 'desc',
  voice: 'human', commentarySec: 12, gameMusicAudible: false, containsSpoiler: false, isCutsceneOnly: false, templateId: 'A',
  ...over,
});
const codes = (r: ReturnType<typeof checkClip>) => r.findings.map((f) => f.code);

describe('checkClip', () => {
  it('unknown game gets a warning to check the publisher policy', () => {
    const r = checkClip(clip(), { earningMethods: ['ads'], recentClips: [] });
    assert.equal(r.status, 'warn');
    assert.deepEqual(codes(r), ['publisher-policy-unknown']);
  });

  it('blocks earning from GTA footage, because the publisher only allows non-commercial use', () => {
    const r = checkClip(clip({ game: 'GTA VI' }), { earningMethods: ['ads'], recentClips: [] });
    assert.equal(r.status, 'block');
    assert.ok(codes(r).includes('publisher-non-commercial'));
  });

  it('GTA with no earning methods is not blocked on that rule', () => {
    const r = checkClip(clip({ game: 'Grand Theft Auto VI' }), { earningMethods: [], recentClips: [] });
    assert.equal(r.status, 'ok');
  });

  it('override turns the publisher block into a warning', () => {
    const r = checkClip(clip({ game: 'gta vi' }), { earningMethods: ['affiliate'], recentClips: [], overridePublisherPolicy: true });
    assert.equal(r.status, 'warn');
  });

  it('blocks spoilers, warns on cutscene-only and licensed music', () => {
    const policies = [{ match: ['some racing'], monetization: 'allowed' as const, note: 'ok' }];
    const r = checkClip(clip({ containsSpoiler: true, isCutsceneOnly: true, gameMusicAudible: true }), { earningMethods: ['ads'], recentClips: [], policies });
    assert.equal(r.status, 'block');
    assert.deepEqual(codes(r).sort(), ['cutscene-only', 'licensed-music', 'spoiler']);
  });

  it('warns when there is no original commentary', () => {
    const policies = [{ match: ['some racing'], monetization: 'allowed' as const, note: 'ok' }];
    assert.ok(codes(checkClip(clip({ voice: 'none', commentarySec: 0 }), { earningMethods: ['ads'], recentClips: [], policies })).includes('no-original-input'));
    assert.ok(codes(checkClip(clip({ commentarySec: 2 }), { earningMethods: ['ads'], recentClips: [], policies })).includes('no-original-input'));
  });

  it('flags a repetitive template and a synthetic-voice pattern', () => {
    const policies = [{ match: ['some racing'], monetization: 'allowed' as const, note: 'ok' }];
    const recent = Array.from({ length: 8 }, (_, i) => clip({ id: `r${i}`, voice: 'synthetic', templateId: 'A' }));
    const r = checkClip(clip({ voice: 'synthetic', templateId: 'A' }), { earningMethods: ['ads'], recentClips: recent, policies });
    assert.deepEqual(codes(r).sort(), ['repetitive-template', 'synthetic-pattern']);
    const varied = Array.from({ length: 8 }, (_, i) => clip({ id: `v${i}`, templateId: i % 2 ? 'A' : 'B' }));
    assert.equal(checkClip(clip({ templateId: 'C' }), { earningMethods: ['ads'], recentClips: varied, policies }).status, 'ok');
  });

  it('blocks bad titles and descriptions', () => {
    const policies = [{ match: ['some racing'], monetization: 'allowed' as const, note: 'ok' }];
    const ctx = { earningMethods: ['ads' as const], recentClips: [], policies };
    assert.ok(codes(checkClip(clip({ title: '  ' }), ctx)).includes('title-empty'));
    assert.ok(codes(checkClip(clip({ title: 'x'.repeat(101) }), ctx)).includes('title-long'));
    assert.ok(codes(checkClip(clip({ description: 'x'.repeat(5001) }), ctx)).includes('description-long'));
  });
});

describe('planSchedule', () => {
  // 2026-12-14 07:00 UTC = 12:00 in Karachi (UTC+5)
  const start = new Date('2026-12-14T07:00:00Z');

  it('uses local slots, respects the daily cap and the minimum gap', () => {
    const plan = planSchedule(['a', 'b', 'c', 'd', 'e'], { start, maxPerDay: 2, minGapHours: 6, slots: ['13:00', '19:00', '22:00'] });
    // Karachi 13:00 = 08:00 UTC, 19:00 = 14:00 UTC. 22:00 is skipped (daily cap 2).
    assert.deepEqual(plan.map((p) => p.at.toISOString()), [
      '2026-12-14T08:00:00.000Z',
      '2026-12-14T14:00:00.000Z',
      '2026-12-15T08:00:00.000Z',
      '2026-12-15T14:00:00.000Z',
      '2026-12-16T08:00:00.000Z',
    ]);
    assert.deepEqual(plan.map((p) => p.id), ['a', 'b', 'c', 'd', 'e']);
  });

  it('never schedules before the start time', () => {
    const late = new Date('2026-12-14T15:00:00Z'); // 20:00 in Karachi
    const [first] = planSchedule(['a'], { start: late, slots: ['13:00', '19:00', '22:00'], minGapHours: 1 });
    assert.equal(first.at.toISOString(), '2026-12-14T17:00:00.000Z'); // 22:00 Karachi
  });

  it('keeps the minimum gap between clips', () => {
    const plan = planSchedule(['a', 'b'], { start, slots: ['13:00', '15:00'], minGapHours: 6, maxPerDay: 5 });
    assert.equal(plan.length, 2);
    assert.ok(plan[1].at.getTime() - plan[0].at.getTime() >= 6 * 3_600_000);
  });
});
