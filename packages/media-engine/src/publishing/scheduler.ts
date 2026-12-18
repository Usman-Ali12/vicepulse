export interface ScheduleOptions {
  /** First moment a clip may go out. */
  start: Date;
  /** Local time slots, "HH:MM", in the time zone given by utcOffsetMinutes. */
  slots?: string[];
  /** Pakistan is UTC+5 = 300. */
  utcOffsetMinutes?: number;
  maxPerDay?: number;
  minGapHours?: number;
}

export interface ScheduledItem {
  id: string;
  at: Date;
}

/**
 * Spreads clips over time slots: a steady, human-looking pace instead of a burst of uploads.
 * The slot times are a starting guess. Use learning/bestPostingHours to replace them with your own data.
 */
export function planSchedule(ids: string[], opts: ScheduleOptions): ScheduledItem[] {
  const slots = (opts.slots ?? ['13:00', '19:00', '22:00']).slice().sort();
  const offsetMs = (opts.utcOffsetMinutes ?? 300) * 60_000;
  const maxPerDay = opts.maxPerDay ?? 2;
  const gapMs = (opts.minGapHours ?? 6) * 3_600_000;

  const out: ScheduledItem[] = [];
  const startLocal = new Date(opts.start.getTime() + offsetMs);
  let dayUtcMidnightLocal = Date.UTC(startLocal.getUTCFullYear(), startLocal.getUTCMonth(), startLocal.getUTCDate());
  let lastAt = -Infinity;
  let guard = 0;

  while (out.length < ids.length && guard++ < 3650) {
    let usedToday = 0;
    for (const slot of slots) {
      if (out.length >= ids.length || usedToday >= maxPerDay) break;
      const [h, m] = slot.split(':').map(Number);
      const at = dayUtcMidnightLocal + (h * 60 + m) * 60_000 - offsetMs;
      if (at < opts.start.getTime() || at - lastAt < gapMs) continue;
      out.push({ id: ids[out.length], at: new Date(at) });
      lastAt = at;
      usedToday++;
    }
    dayUtcMidnightLocal += 86_400_000;
  }
  return out;
}
