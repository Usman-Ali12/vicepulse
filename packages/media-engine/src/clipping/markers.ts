import { promises as fs } from 'node:fs';

export interface Marker {
  timeSec: number;
  label?: string;
}

const sidecar = (recordingPath: string) => `${recordingPath}.markers.json`;

/** Markers you set while recording (hotkey or dashboard button), saved next to the video. */
export async function saveMarkers(recordingPath: string, markers: Marker[]): Promise<void> {
  await fs.writeFile(sidecar(recordingPath), JSON.stringify({ markers }, null, 2), 'utf8');
}

/** Returns [] if the recording has no markers file. */
export async function loadMarkers(recordingPath: string): Promise<Marker[]> {
  try {
    const raw = JSON.parse(await fs.readFile(sidecar(recordingPath), 'utf8'));
    const list: unknown[] = Array.isArray(raw) ? raw : raw.markers ?? [];
    return list
      .map((m) => (typeof m === 'number' ? { timeSec: m } : (m as Marker)))
      .filter((m) => typeof m.timeSec === 'number' && Number.isFinite(m.timeSec) && m.timeSec >= 0);
  } catch (e: any) {
    if (e?.code === 'ENOENT') return [];
    throw e;
  }
}
