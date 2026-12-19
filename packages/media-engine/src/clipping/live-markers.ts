import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import { Marker } from './markers';

/** One tap on the phone "Mark moment" button: just the wall-clock time. */
export interface LiveMarker {
  at: string;
  label?: string;
}

/**
 * When did this recording start? OBS puts the start time in the file name ("2026-12-18 05-36-43.mkv").
 * If the name has no time, assume the recording ended when the file was last written.
 */
export function recordingStartMs(recordingPath: string, durationSec: number, mtimeMs: number): number {
  const m = /(\d{4})-(\d{2})-(\d{2})[ _T](\d{2})[-:](\d{2})[-:](\d{2})/.exec(path.basename(recordingPath));
  if (m) {
    const [y, mo, d, h, mi, s] = m.slice(1).map(Number);
    return new Date(y, mo - 1, d, h, mi, s).getTime();
  }
  return mtimeMs - durationSec * 1000;
}

/** Marks that fall inside the recording, as seconds from its start. Allows a little slack at both ends. */
export function convertLiveMarkers(entries: LiveMarker[], startMs: number, durationSec: number, slackSec = 2): Marker[] {
  return entries
    .map((e) => ({ timeSec: (Date.parse(e.at) - startMs) / 1000, label: e.label }))
    .filter((m) => Number.isFinite(m.timeSec) && m.timeSec >= -slackSec && m.timeSec <= durationSec + slackSec)
    .map((m) => ({ ...m, timeSec: Math.min(durationSec, Math.max(0, m.timeSec)) }));
}

export async function loadLiveMarkers(file: string): Promise<LiveMarker[]> {
  try {
    const raw = JSON.parse(await fs.readFile(file, 'utf8'));
    return (Array.isArray(raw) ? raw : raw.markers ?? []).filter((m: any) => m && typeof m.at === 'string');
  } catch (e: any) {
    if (e?.code === 'ENOENT') return [];
    throw e;
  }
}

async function save(file: string, list: LiveMarker[]): Promise<void> {
  const tmp = `${file}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(list, null, 2), 'utf8');
  await fs.rename(tmp, file);
}

export async function appendLiveMarker(file: string, marker: LiveMarker): Promise<LiveMarker[]> {
  const list = [...(await loadLiveMarkers(file)), marker];
  await save(file, list);
  return list;
}

export async function removeLastLiveMarker(file: string): Promise<LiveMarker[]> {
  const list = (await loadLiveMarkers(file)).slice(0, -1);
  await save(file, list);
  return list;
}

export async function liveMarkersForRecording(liveFile: string, recordingPath: string, durationSec: number): Promise<Marker[]> {
  const entries = await loadLiveMarkers(liveFile);
  if (!entries.length) return [];
  const { mtimeMs } = await fs.stat(recordingPath);
  return convertLiveMarkers(entries, recordingStartMs(recordingPath, durationSec, mtimeMs), durationSec);
}
