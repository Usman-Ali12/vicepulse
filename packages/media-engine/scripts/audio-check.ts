/**
 * Checks a recording's audio for the usual OBS problems: doubled sound (the same audio captured twice)
 * and a mic that is not on its own track.
 *
 *   npm run audio-check -- "D:/Vicepulse/recordings/2026-12-18 05-36-43.mkv"
 *
 * Tip: record 15 seconds of gameplay with some sound, run this, change the OBS settings, and run it again.
 */
import { FFMPEG_HELP, ffmpegProblem } from '../src/clipping/exec';
import { diagnoseAudio } from '../src/clipping/audio-diagnose';

(async () => {
  const file = process.argv[2];
  if (!file) {
    console.error('Usage: npm run audio-check -- "path to a recording"');
    process.exit(1);
  }
  const problem = await ffmpegProblem();
  if (problem) {
    console.error(`${problem}\n\n${FFMPEG_HELP}`);
    process.exit(1);
  }
  const d = await diagnoseAudio(file);
  console.log(`Audio tracks in the file: ${d.tracks}`);
  if (!d.problems.length) {
    console.log('No problems found: no doubled sound, and the tracks are different from each other.');
    return;
  }
  console.log('\nProblems found:');
  d.problems.forEach((p) => console.log(`  - ${p}`));
  console.log('\nWhat to try:');
  d.fixes.forEach((f) => console.log(`  - ${f}`));
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
