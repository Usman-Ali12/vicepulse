export interface WordTiming {
  text: string;
  /** Seconds. Absolute (recording time) unless a function says clip-relative. */
  startSec: number;
  endSec: number;
}

export interface BrandColors {
  /** Caption text. */
  text: string;
  /** The word being spoken right now. */
  active: string;
  /** Watermark bar, progress bar, CTA handle. */
  accent: string;
  /** Outline around text. */
  stroke: string;
}

export interface BrandConfig {
  name: string;
  /** Big header text in the stacked layout. */
  title: string;
  /** Shown as the watermark and in the end card. */
  handle: string;
  colors: BrandColors;
  /** Optional PNG logo. If set it replaces the text watermark. */
  logoPath?: string;
  /** End-card line in Urdu (above the handle). */
  ctaUrdu: string;
}

export const DEFAULT_BRAND: BrandConfig = {
  name: 'GTAURDUZONE',
  title: 'GTA 6 URDU ZONE',
  handle: '@GTAURDUZONE',
  colors: { text: '#FFFFFF', active: '#FFE600', accent: '#FF2D95', stroke: '#000000' },
  ctaUrdu: 'مزید ویڈیوز کے لیے فالو کریں',
};

export type LayoutMode = 'stacked' | 'blur-fit' | 'fill';
export type UrduFont = 'naskh' | 'nastaliq';

export interface OverlayToggles {
  captions: boolean;
  watermark: boolean;
  hook: boolean;
  cta: boolean;
  progress: boolean;
}

export const ALL_OVERLAYS: OverlayToggles = { captions: true, watermark: true, hook: true, cta: true, progress: true };

/** Short opening lines (Urdu and English). Replace with ones that sound like you. */
export const HOOK_PRESETS: string[] = ['یہ دیکھو!', 'آخر تک دیکھیں', 'یقین نہیں آئے گا', 'WAIT FOR IT', 'ایسا پہلے کبھی نہیں دیکھا'];
