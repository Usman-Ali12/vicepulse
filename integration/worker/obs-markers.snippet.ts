// SNIPPET: merge into the ObsService from the OBS setup step (apps/worker/src/obs/obs.service.ts).
// Lets you press a button (or hit an endpoint from Stream Deck / AutoHotkey) during play to flag "clip this".
import { saveMarkers, Marker } from '@vicepulse/media-engine'; // adjust package name to your repo

// inside class ObsService:
private markers: Marker[] = [];

/** Call this while recording, e.g. from POST /obs/marker. */
async addMarker(label?: string) {
  const status = await this.obs.call('GetRecordStatus');
  if (!status.outputActive) throw new Error('OBS is not recording');
  this.markers.push({ timeSec: status.outputDuration / 1000, label });
}

// inside the 'RecordStateChanged' handler, when outputState === 'OBS_WEBSOCKET_OUTPUT_STOPPED':
//   if (e.outputPath) {
//     await saveMarkers(e.outputPath, this.markers);   // writes <recording>.markers.json next to the video
//     this.markers = [];
//     this.enqueueIngest(e.outputPath, 'recording');   // then queue 'clip-detect' with this path
//   }
// If OBS was started as a new recording, also reset this.markers on the 'OBS_WEBSOCKET_OUTPUT_STARTED' event.
