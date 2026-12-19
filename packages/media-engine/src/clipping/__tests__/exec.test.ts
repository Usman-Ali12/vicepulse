import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import { ffmpegProblem } from '../exec';

describe('ffmpegProblem', () => {
  it('reports a clear problem when ffmpeg cannot be found', async () => {
    const old = process.env.FFMPEG_PATH;
    process.env.FFMPEG_PATH = 'definitely-not-installed-ffmpeg';
    try {
      const msg = await ffmpegProblem();
      assert.ok(msg && msg.includes('ffmpeg was not found'));
    } finally {
      if (old === undefined) delete process.env.FFMPEG_PATH;
      else process.env.FFMPEG_PATH = old;
    }
  });
});
