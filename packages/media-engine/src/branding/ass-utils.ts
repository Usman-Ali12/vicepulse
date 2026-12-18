const ARABIC_SCRIPT = /[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/;
export const RLM = '\u200F';

export const isArabicScript = (s: string): boolean => ARABIC_SCRIPT.test(s);

/** '#RRGGBB' -> ASS style colour '&HAABBGGRR'. alpha: 0 = opaque, 255 = invisible. */
export function styleColor(hex: string, alpha = 0): string {
  const { r, g, b } = parseHex(hex);
  const h = (n: number) => n.toString(16).padStart(2, '0').toUpperCase();
  return `&H${h(alpha)}${h(b)}${h(g)}${h(r)}`;
}

/** '#RRGGBB' -> colour for override tags '&HBBGGRR&'. */
export function tagColor(hex: string): string {
  const { r, g, b } = parseHex(hex);
  const h = (n: number) => n.toString(16).padStart(2, '0').toUpperCase();
  return `&H${h(b)}${h(g)}${h(r)}&`;
}

export const tagAlpha = (alpha: number) => `&H${alpha.toString(16).padStart(2, '0').toUpperCase()}&`;

function parseHex(hex: string) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) throw new Error(`Bad colour "${hex}", use #RRGGBB`);
  const n = parseInt(m[1], 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

/** H:MM:SS.cc */
export function assTime(sec: number): string {
  const cs = Math.max(0, Math.round(sec * 100));
  const h = Math.floor(cs / 360000);
  const m = Math.floor((cs % 360000) / 6000);
  const s = Math.floor((cs % 6000) / 100);
  return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(cs % 100).padStart(2, '0')}`;
}

/** Removes characters that would be read as ASS commands. */
export function sanitize(text: string): string {
  return text.replace(/[{}\\]/g, '').replace(/[\r\n\t]+/g, ' ').trim();
}

/** Greedy word wrap into lines of at most maxChars characters. */
export function wrapLines(text: string, maxChars: number): string[] {
  const lines: string[] = [];
  let cur = '';
  for (const w of text.split(/\s+/).filter(Boolean)) {
    if (cur && (cur + ' ' + w).length > maxChars) {
      lines.push(cur);
      cur = w;
    } else cur = cur ? `${cur} ${w}` : w;
  }
  if (cur) lines.push(cur);
  return lines;
}

/**
 * libass merges neighbouring words that have identical styling into one run, and inside such a run
 * right-to-left words can come out in the wrong order (seen with Urdu when only some words change colour).
 * Giving every other word a colour that differs by one unit of blue (invisible to the eye) keeps each
 * word its own run, which lays out correctly.
 */
export function nudgeColor(hex: string): string {
  const { r, g, b } = parseHex(hex);
  const nb = b === 255 ? 254 : b + 1;
  const h = (n: number) => n.toString(16).padStart(2, '0').toUpperCase();
  return `#${h(r)}${h(g)}${h(nb)}`;
}
