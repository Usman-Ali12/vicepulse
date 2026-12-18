import { promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

declare const __dirname: string | undefined;

/** Folder with the bundled fonts. Override with VICEPULSE_FONTS_DIR. */
export function fontsDir(): string {
  if (process.env.VICEPULSE_FONTS_DIR) return process.env.VICEPULSE_FONTS_DIR;
  const base = typeof __dirname === 'string' ? path.resolve(__dirname, '../../assets/fonts') : path.resolve(process.cwd(), 'packages/media-engine/assets/fonts');
  return base;
}

export interface WorkDir {
  dir: string;
  cleanup: () => Promise<void>;
}

/**
 * ffmpeg's ass filter needs file paths inside the filter text, and Windows paths (C:\...) break that.
 * So the subtitle file and fonts go into a temp folder and ffmpeg runs with that folder as its working
 * directory, which lets the filter use the plain relative names cap.ass and fonts.
 */
export async function prepareWorkDir(assText: string): Promise<WorkDir> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'vicepulse-ass-'));
  await fs.writeFile(path.join(dir, 'cap.ass'), assText, 'utf8');
  const src = fontsDir();
  await fs.mkdir(path.join(dir, 'fonts'));
  for (const f of await fs.readdir(src)) {
    if (/\.(ttf|otf)$/i.test(f)) await fs.copyFile(path.join(src, f), path.join(dir, 'fonts', f));
  }
  return { dir, cleanup: () => fs.rm(dir, { recursive: true, force: true }) };
}
