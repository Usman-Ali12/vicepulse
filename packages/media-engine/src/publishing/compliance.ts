export type EarningMethod = 'ads' | 'affiliate' | 'memberships' | 'sponsorship' | 'merch';
export type VoiceType = 'human' | 'synthetic' | 'none';

export interface GamePolicy {
  /** Lower-case words that identify the game in a clip's `game` field. */
  match: string[];
  monetization: 'allowed' | 'non-commercial-only' | 'unknown';
  note: string;
  sourceUrl?: string;
  checkedOn?: string;
}

/**
 * Publisher rules change. Treat this list as a starting point and re-check before relying on it.
 * Add a game here only after reading its publisher's content policy.
 */
export const GAME_POLICIES: GamePolicy[] = [
  {
    match: ['gta', 'grand theft auto'],
    monetization: 'non-commercial-only',
    note:
      "Rockstar/Take-Two say fan footage is fine when 'non-commercial', meaning you don't make money from it or use it to promote a product or service. " +
      'Spoilers and isolated cutscenes get removed, and they can change the policy at any time.',
    sourceUrl: 'https://support.rockstargames.com/articles/7bNaeoMFTV0iUDGhStTXvz/policy-on-posting-copyrighted-material',
    checkedOn: '2026-12-14',
  },
];

export interface ClipDraft {
  id: string;
  game: string;
  title: string;
  description: string;
  /** Who speaks in the clip. 'synthetic' = TTS voice. */
  voice: VoiceType;
  /** Seconds of your own commentary or reaction in the clip. */
  commentarySec: number;
  /** Licensed game music (e.g. in-game radio) can be heard. */
  gameMusicAudible: boolean;
  containsSpoiler: boolean;
  isCutsceneOnly: boolean;
  /** Which intro/outro/layout template was used. Same id = same look. */
  templateId: string;
}

export interface CheckContext {
  /** How you plan to earn from this channel. Empty = no earning, hobby channel. */
  earningMethods: EarningMethod[];
  /** Your last published clips, newest first. */
  recentClips: ClipDraft[];
  policies?: GamePolicy[];
  /** You asked the publisher for permission, or accept the risk. Turns the publisher block into a warning. */
  overridePublisherPolicy?: boolean;
}

export interface Finding {
  code: string;
  severity: 'warn' | 'block';
  message: string;
  fix?: string;
}

export interface CheckResult {
  status: 'ok' | 'warn' | 'block';
  findings: Finding[];
}

export const TITLE_MAX = 100;
export const DESCRIPTION_MAX = 5000;

export function findPolicy(game: string, policies: GamePolicy[] = GAME_POLICIES): GamePolicy | undefined {
  const g = game.toLowerCase();
  return policies.find((p) => p.match.some((m) => g.includes(m)));
}

/** Checks one clip before it goes in the publish queue. A human still decides. */
export function checkClip(clip: ClipDraft, ctx: CheckContext): CheckResult {
  const f: Finding[] = [];
  const earning = ctx.earningMethods.length > 0;

  // --- publisher permission
  const policy = findPolicy(clip.game, ctx.policies);
  if (!policy) {
    f.push({
      code: 'publisher-policy-unknown',
      severity: 'warn',
      message: `No saved content policy for "${clip.game}".`,
      fix: "Read the publisher's policy on monetized videos before publishing, then add it to GAME_POLICIES.",
    });
  } else if (policy.monetization === 'non-commercial-only' && earning) {
    f.push({
      code: 'publisher-non-commercial',
      severity: ctx.overridePublisherPolicy ? 'warn' : 'block',
      message: `The publisher only allows non-commercial use of this game's footage. ${policy.note}`,
      fix: 'Use a game whose publisher allows monetization, ask the publisher for permission, or run this channel without earning from it.',
    });
  } else if (policy.monetization === 'unknown') {
    f.push({ code: 'publisher-policy-unknown', severity: 'warn', message: policy.note });
  }

  // --- content
  if (clip.containsSpoiler) {
    f.push({ code: 'spoiler', severity: 'block', message: 'Clip shows a story reveal or ending.', fix: 'Cut it, or hold it until it is safe to show.' });
  }
  if (clip.isCutsceneOnly) {
    f.push({ code: 'cutscene-only', severity: 'warn', message: 'Clip is only a cutscene.', fix: 'Use real gameplay, or put the cutscene inside a longer play-through.' });
  }
  if (clip.gameMusicAudible) {
    f.push({ code: 'licensed-music', severity: 'warn', message: 'Licensed game music (e.g. radio) is audible, which can trigger Content ID claims.', fix: 'Mute or replace the game music under your voice.' });
  }

  // --- originality (YouTube: mass-produced / repetitive content is not monetizable)
  if (clip.voice === 'none' || clip.commentarySec < 5) {
    f.push({
      code: 'no-original-input',
      severity: 'warn',
      message: 'Almost no original commentary in this clip.',
      fix: 'Add your own reaction or explanation (5+ seconds), not just raw footage.',
    });
  }
  const last10 = ctx.recentClips.slice(0, 10);
  const sameTemplate = last10.filter((c) => c.templateId === clip.templateId).length;
  if (last10.length >= 5 && sameTemplate >= 6) {
    f.push({
      code: 'repetitive-template',
      severity: 'warn',
      message: `${sameTemplate} of your last ${last10.length} clips use the same template.`,
      fix: 'Rotate intros, layouts and structure so videos are not near-copies of each other.',
    });
  }
  if (clip.voice === 'synthetic') {
    const synthSame = last10.filter((c) => c.voice === 'synthetic' && c.templateId === clip.templateId).length;
    if (synthSame >= 3) {
      f.push({
        code: 'synthetic-pattern',
        severity: 'warn',
        message: 'Several recent clips are the same template with a synthetic voice, which looks mass-produced.',
        fix: 'Record your own voice for the hook, and add your own take in every clip.',
      });
    }
  }

  // --- metadata
  if (!clip.title.trim()) f.push({ code: 'title-empty', severity: 'block', message: 'Title is empty.' });
  if (clip.title.length > TITLE_MAX) f.push({ code: 'title-long', severity: 'block', message: `Title is ${clip.title.length} characters (max ${TITLE_MAX}).` });
  if (clip.description.length > DESCRIPTION_MAX) f.push({ code: 'description-long', severity: 'block', message: `Description is ${clip.description.length} characters (max ${DESCRIPTION_MAX}).` });

  const status = f.some((x) => x.severity === 'block') ? 'block' : f.length ? 'warn' : 'ok';
  return { status, findings: f };
}
