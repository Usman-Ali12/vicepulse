import { strict as assert } from 'node:assert';
import { ffmpegBin, run } from '../../clipping/exec';

/** A 60 second test recording: quiet, with three loud flashing moments. Not a test file, so it is not run on its own. */
export async function makeRecording(file: string) {
  const when = 'between(t,15,16.5)+between(t,33,34)+between(t,48,49.5)';
  const r = await run(ffmpegBin(), [
    '-y', '-hide_banner', '-loglevel', 'error',
    '-f', 'lavfi', '-i', `color=c=blue:s=640x360:r=30:d=60,drawbox=x=0:y=0:w=iw:h=ih:color=red:t=fill:enable='${when}'`,
    '-f', 'lavfi', '-i', `aevalsrc='0.02*sin(2*PI*220*t)+0.01*(random(0)-0.5)+0.6*sin(2*PI*440*t)*(${when})':s=48000:d=60`,
    '-c:v', 'libx264', '-preset', 'ultrafast', '-g', '30', '-c:a', 'aac', '-shortest', file,
  ]);
  assert.equal(r.code, 0, r.stderr);
}

