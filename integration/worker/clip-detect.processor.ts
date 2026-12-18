// TEMPLATE: copy to apps/worker/src/ and register ClipDetectProcessor + the 'clip-detect' queue in your worker module.
// Written for @nestjs/bullmq. Not compiled against your repo, adjust imports and package names to match yours.
import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import { Job } from 'bullmq';
// Adjust to however your monorepo exposes packages/media-engine:
import { analyzeRecording, renderCandidates } from '@vicepulse/media-engine';
import * as path from 'node:path';

export interface ClipDetectJob {
  recordingId: string;
  /** Full path of the OBS recording, e.g. D:\Vicepulse\2026-12-14.mkv */
  path: string;
}

// concurrency: 1 on purpose. Two FFmpeg jobs at once will freeze a dual-core i3.
@Processor('clip-detect', { concurrency: 1 })
export class ClipDetectProcessor extends WorkerHost {
  private log = new Logger(ClipDetectProcessor.name);

  // constructor(private clips: ClipsService) { super(); }   // your service that saves ClipEntity rows

  async process(job: Job<ClipDetectJob>) {
    const { recordingId, path: file } = job.data;

    await job.updateProgress(5);
    const { candidates } = await analyzeRecording(file, { maxClips: 5 });
    this.log.log(`${candidates.length} candidate clips for ${recordingId}`);
    if (!candidates.length) return { recordingId, clips: 0 };

    await job.updateProgress(30);
    const outDir = path.join(path.dirname(file), 'clips', recordingId);
    const rendered = await renderCandidates(file, candidates, { outDir, vertical: true, encoder: 'auto' }, (done, total) =>
      job.updateProgress(30 + Math.round((done / total) * 65)),
    );

    // Save one ClipEntity per rendered clip with status 'rendered', then show them in the dashboard for approval.
    // await this.clips.saveAll(recordingId, rendered);

    // Nothing is published from here. Approved clips continue to the Urdu script / voice / subtitle stage.
    return { recordingId, clips: rendered.length };
  }
}
