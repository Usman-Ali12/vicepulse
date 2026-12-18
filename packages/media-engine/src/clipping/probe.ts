import { ffprobeBin, run, tail } from './exec';

export async function probeDuration(file: string): Promise<number> {
  const r = await run(ffprobeBin(), [
    '-v', 'error',
    '-show_entries', 'format=duration',
    '-of', 'default=nw=1:nk=1',
    file,
  ]);
  const d = parseFloat(r.stdout.trim());
  if (r.code !== 0 || !Number.isFinite(d)) {
    throw new Error(`ffprobe could not read the duration of ${file}: ${tail(r.stderr)}`);
  }
  return d;
}

/** How many audio tracks the recording has (OBS can record the game and your mic on separate tracks). */
export async function probeAudioStreamCount(file: string): Promise<number> {
  const r = await run(ffprobeBin(), ['-v', 'error', '-select_streams', 'a', '-show_entries', 'stream=index', '-of', 'csv=p=0', file]);
  if (r.code !== 0) throw new Error(`ffprobe could not read the audio tracks of ${file}: ${tail(r.stderr)}`);
  return r.stdout.split(/\r?\n/).filter((l) => l.trim() !== '').length;
}
