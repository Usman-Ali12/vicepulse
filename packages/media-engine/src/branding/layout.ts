import { LayoutMode } from './types';

export interface Layout {
  width: number;
  height: number;
  portrait: boolean;
  captionY: number;
  latinSize: number;
  urduSize: number;
  captionMaxChars: number;
  hookY: number;
  hookLatinSize: number;
  hookUrduSize: number;
  hookMaxChars: number;
  wmX: number;
  wmY: number;
  wmSize: number;
  progressH: number;
  /** Stacked layout: header on top, 16:9 gameplay in the middle, captions below. */
  stacked: boolean;
  gameTop: number;
  gameH: number;
  lineH: number;
  titleY: number;
  titleSize: number;
  handleY: number;
  handleSize: number;
}

/**
 * Positions as fractions of the frame. For 9:16 they keep text clear of the usual TikTok / Reels / Shorts
 * interface areas (top bar, bottom caption and buttons). These are approximate, so check one clip on each app.
 */
export function layoutFor(width: number, height: number, mode: LayoutMode): Layout {
  const H = height;
  if (height >= width) {
    const stacked = mode === 'stacked';
    return {
      width, height, portrait: true,
      stacked,
      gameTop: Math.round(H * 0.27),
      gameH: Math.round((width * 9) / 16 / 2) * 2,
      lineH: Math.max(4, Math.round(H * 0.0032)),
      titleY: Math.round(H * 0.15),
      titleSize: Math.round(H * 0.062),
      handleY: Math.round(H * 0.215),
      handleSize: Math.round(H * 0.028),
      captionY: Math.round(H * (stacked ? 0.69 : mode === 'fill' ? 0.64 : 0.705)),
      latinSize: Math.round(H * 0.052),
      urduSize: Math.round(H * 0.062),
      captionMaxChars: 24,
      hookY: Math.round(H * (stacked ? 0.18 : 0.27)),
      hookLatinSize: Math.round(H * (stacked ? 0.068 : 0.056)),
      hookUrduSize: Math.round(H * (stacked ? 0.085 : 0.068)),
      hookMaxChars: 16,
      wmX: Math.round(width * 0.055),
      wmY: Math.round(H * 0.125),
      wmSize: Math.round(H * 0.021),
      progressH: Math.max(6, Math.round(H * 0.0042)),
    };
  }
  return {
    width, height, portrait: false,
    stacked: false, gameTop: 0, gameH: height, lineH: 0, titleY: 0, titleSize: 0, handleY: 0, handleSize: 0,
    captionY: Math.round(H * 0.84),
    latinSize: Math.round(H * 0.075),
    urduSize: Math.round(H * 0.07),
    captionMaxChars: 34,
    hookY: Math.round(H * 0.2),
    hookLatinSize: Math.round(H * 0.085),
    hookUrduSize: Math.round(H * 0.08),
    hookMaxChars: 28,
    wmX: Math.round(width * 0.03),
    wmY: Math.round(H * 0.06),
    wmSize: Math.round(H * 0.04),
    progressH: Math.max(4, Math.round(H * 0.008)),
  };
}
