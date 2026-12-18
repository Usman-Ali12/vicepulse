import { chunkWords, ChunkOptions } from './captions';
import { assTime, isArabicScript, nudgeColor, RLM, sanitize, styleColor, tagAlpha, tagColor, wrapLines } from './ass-utils';
import { Layout, layoutFor } from './layout';
import { ALL_OVERLAYS, BrandConfig, DEFAULT_BRAND, HOOK_PRESETS, LayoutMode, OverlayToggles, UrduFont, WordTiming } from './types';

const LATIN_FONT = 'Anton';
const URDU_FONTS: Record<UrduFont, string> = { naskh: 'Noto Naskh Arabic', nastaliq: 'Noto Nastaliq Urdu' };

export interface BuildAssOptions {
  width: number;
  height: number;
  durationSec: number;
  /** Clip-relative times (0 = first frame of the clip). */
  words: WordTiming[];
  brand?: BrandConfig;
  layoutMode?: LayoutMode;
  urduFont?: UrduFont;
  hook?: string;
  overlays?: Partial<OverlayToggles>;
  chunk?: Partial<ChunkOptions>;
  /** A logo image replaces the text watermark. */
  hasLogo?: boolean;
}

interface Run {
  text: string;
  size: number;
  color: string;
}

/** One styled text run per word, so fonts can switch between Urdu and English words. Spaces stay outside the runs. */
function runs(text: string, o: { urduFont: string; latinSize: number; urduSize: number; color: string; upper?: boolean }): string {
  const words = sanitize(text).split(/\s+/).filter(Boolean);
  const arabic = words.filter(isArabicScript).length;
  const body = words
    .map((w, i) => {
      const urdu = isArabicScript(w);
      const fn = urdu ? o.urduFont : LATIN_FONT;
      const fs = urdu ? o.urduSize : o.latinSize;
      const col = i % 2 ? nudgeColor(o.color) : o.color;
      return `{\\fn${fn}\\fs${fs}\\b${urdu ? 1 : 0}\\1c${tagColor(col)}}${urdu || o.upper === false ? w : w.toUpperCase()}`;
    })
    .join(' ');
  // A line with any Urdu word is part of an Urdu sentence, so lay it out right to left.
  return (arabic > 0 ? RLM : '') + body;
}

export function buildAss(opts: BuildAssOptions): string {
  const brand = opts.brand ?? DEFAULT_BRAND;
  const L: Layout = layoutFor(opts.width, opts.height, opts.layoutMode ?? 'stacked');
  const on = { ...ALL_OVERLAYS, ...opts.overlays };
  const urduFont = URDU_FONTS[opts.urduFont ?? 'naskh'];
  const dur = opts.durationSec;
  const c = brand.colors;
  const events: string[] = [];
  const ev = (layer: number, start: number, end: number, style: string, text: string) => {
    if (end - start < 0.03) return;
    events.push(`Dialogue: ${layer},${assTime(start)},${assTime(Math.min(end, dur))},${style},,0,0,0,,${text}`);
  };

  // --- progress bar along the top edge
  if (on.progress) {
    const ms = Math.round(dur * 1000);
    ev(0, 0, dur, 'Draw', `{\\an7\\pos(0,0)\\1c${tagColor(c.accent)}\\fscx0\\t(0,${ms},\\fscx100)\\p1}m 0 0 l ${L.width} 0 ${L.width} ${L.progressH} 0 ${L.progressH}{\\p0}`);
  }

  // --- channel watermark (a logo image replaces it)
  if (on.watermark && !opts.hasLogo && !L.stacked) {
    const barH = Math.round(L.wmSize * 1.5);
    ev(1, 0, dur, 'Draw', `{\\an7\\pos(${L.wmX - Math.round(L.wmSize * 0.5)},${L.wmY - Math.round(L.wmSize * 0.2)})\\1c${tagColor(c.accent)}\\p1}m 0 0 l ${Math.round(L.wmSize * 0.22)} 0 ${Math.round(L.wmSize * 0.22)} ${barH} 0 ${barH}{\\p0}`);
    ev(1, 0, dur, 'Pill', `{\\an7\\pos(${L.wmX},${L.wmY})\\fn${LATIN_FONT}\\fs${L.wmSize}\\1c${tagColor(c.text)}\\1a${tagAlpha(0x26)}}${sanitize(brand.handle).toUpperCase()}`);
  }

  // --- hook: first seconds, big, above the gameplay
  const hookText = opts.hook ?? HOOK_PRESETS[0];
  const hookEnd = on.hook && hookText ? Math.min(3.2, dur * 0.3) : 0;
  const ctaStart = on.cta && dur >= 6 ? Math.max(dur - 2.6, dur * 0.7) : dur;

  // --- stacked layout: coloured divider lines around the gameplay and the channel header above it
  if (L.stacked && on.watermark) {
    const line = (y: number) => `{\\an7\\pos(0,${y})\\1c${tagColor(c.accent)}\\p1}m 0 0 l ${L.width} 0 ${L.width} ${L.lineH} 0 ${L.lineH}{\\p0}`;
    ev(0, 0, dur, 'Draw', line(L.gameTop - L.lineH));
    ev(0, 0, dur, 'Draw', line(L.gameTop + L.gameH));
    const title = runs(brand.title, { urduFont, latinSize: L.titleSize, urduSize: L.titleSize, color: '#FFFFFF' });
    const handle = runs(brand.handle, { urduFont, latinSize: L.handleSize, urduSize: L.handleSize, color: c.accent });
    // the header gives way to the hook and the end card, then comes back
    ev(1, hookEnd, ctaStart, 'Hook', `{\\an5\\pos(${L.width / 2},${L.titleY + Math.round(L.handleSize * 0.9)})\\fad(180,150)}${title}\\N${handle}`);
  }

  if (on.hook && hookText) {
    let size = { latin: L.hookLatinSize, urdu: L.hookUrduSize };
    let lines = wrapLines(sanitize(hookText), L.hookMaxChars);
    if (L.stacked && lines.length > 2) {
      // keep the hook to two lines so it stays above the gameplay: wider lines, smaller text
      const text = sanitize(hookText);
      const perLine = Math.ceil(text.length / 2) + 2;
      lines = wrapLines(text, perLine);
      const k = Math.min(0.9, Math.max(0.5, L.hookMaxChars / perLine));
      size = { latin: Math.round(size.latin * k), urdu: Math.round(size.urdu * k) };
    }
    const body = lines.map((ln) => runs(ln, { urduFont, latinSize: size.latin, urduSize: size.urdu, color: '#FFFFFF' })).join('\\N');
    ev(2, 0, hookEnd, 'Hook', `{\\an5\\pos(${L.width / 2},${L.hookY})\\fad(120,260)\\fscx70\\fscy70\\t(0,160,\\fscx106\\fscy106)\\t(160,260,\\fscx100\\fscy100)}${body}`);
  }

  // --- end card: follow prompt
  if (on.cta && dur >= 6) {
    const start = ctaStart;
    const l1 = runs(brand.ctaUrdu, { urduFont, latinSize: Math.round(L.hookLatinSize * 0.8), urduSize: Math.round(L.hookUrduSize * 0.8), color: '#FFFFFF' });
    const l2 = runs(brand.handle, { urduFont, latinSize: Math.round(L.hookLatinSize * 0.95), urduSize: Math.round(L.hookUrduSize * 0.95), color: c.accent });
    ev(2, start, dur, 'Hook', `{\\an5\\pos(${L.width / 2},${L.hookY})\\fad(220,0)}${l1}\\N${l2}`);
  }

  // --- captions: word-by-word highlight
  if (on.captions) {
    for (const chunk of chunkWords(opts.words, { maxChars: L.captionMaxChars, ...opts.chunk })) {
      const rtl = chunk.words.some((w) => isArabicScript(w.text));
      chunk.words.forEach((active, i) => {
        const start = i === 0 ? chunk.startSec : active.startSec;
        const end = i < chunk.words.length - 1 ? chunk.words[i + 1].startSec : chunk.endSec;
        const body = chunk.words
          .map((w, wi) => {
            const urdu = isArabicScript(w.text);
            const clean = sanitize(w.text);
            const color = w === active ? c.active : wi % 2 ? nudgeColor(c.text) : c.text;
            return `{\\fn${urdu ? urduFont : LATIN_FONT}\\fs${urdu ? L.urduSize : L.latinSize}\\b${urdu ? 1 : 0}\\1c${tagColor(color)}}${urdu ? clean : clean.toUpperCase()}`;
          })
          .join(' ');
        const pop = i === 0 ? '\\fscx88\\fscy88\\t(0,100,\\fscx100\\fscy100)' : '';
        ev(3, start, end, 'Cap', `{\\an5\\pos(${L.width / 2},${L.captionY})${pop}}${rtl ? RLM : ''}${body}`);
      });
    }
  }

  const stroke = styleColor(c.stroke);
  const outline = Math.max(4, Math.round(L.latinSize * 0.075));
  return [
    '[Script Info]',
    'ScriptType: v4.00+',
    `PlayResX: ${L.width}`,
    `PlayResY: ${L.height}`,
    'WrapStyle: 2',
    'ScaledBorderAndShadow: yes',
    'YCbCr Matrix: TV.709',
    '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    `Style: Cap,${LATIN_FONT},${L.latinSize},${styleColor(c.text)},&H000000FF,${stroke},${styleColor('#000000', 110)},0,0,0,0,100,100,0,0,1,${outline},3,5,40,40,0,1`,
    `Style: Hook,${LATIN_FONT},${L.hookLatinSize},${styleColor('#FFFFFF')},&H000000FF,${stroke},${styleColor(c.accent)},0,0,0,0,100,100,0,0,1,${Math.round(outline * 1.4)},${Math.round(outline * 1.1)},5,40,40,0,1`,
    `Style: Pill,${LATIN_FONT},${L.wmSize},${styleColor(c.text)},&H000000FF,${styleColor('#000000', 90)},&H00000000,0,0,0,0,100,100,2,0,3,${Math.round(L.wmSize * 0.45)},0,7,0,0,0,1`,
    `Style: Draw,${LATIN_FONT},20,${styleColor(c.accent)},&H000000FF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,0,0,7,0,0,0,1`,
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
    ...events,
    '',
  ].join('\n');
}
