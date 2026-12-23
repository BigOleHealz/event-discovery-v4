export const DEFAULT_TZ = "America/New_York";

/** Offset of `tz` from UTC at `instant`, in minutes (e.g. -300 for EST). */
export function tzOffsetMinutes(instant: Date, tz: string): number {
  const name = new Intl.DateTimeFormat("en-US", { timeZone: tz, timeZoneName: "longOffset" })
    .formatToParts(instant)
    .find((p) => p.type === "timeZoneName")?.value;
  const m = name ? /GMT([+-])(\d{2}):(\d{2})/.exec(name) : null;
  if (!m) return 0; // "GMT" with no suffix means UTC
  return (m[1] === "-" ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3]));
}

/**
 * The UTC instant for a wall-clock time in `tz`. Months are 1-based.
 * For times skipped or repeated by a DST change, the result is within an hour of
 * what a person would mean, which is fine for event listings.
 */
export function zonedTimeToUtc(
  y: number,
  mo: number,
  d: number,
  h = 0,
  mi = 0,
  tz = DEFAULT_TZ,
): Date {
  const asUtc = Date.UTC(y, mo - 1, d, h, mi);
  // Two passes so an offset that changes between the guess and the answer settles.
  let ts = asUtc - tzOffsetMinutes(new Date(asUtc), tz) * 60_000;
  ts = asUtc - tzOffsetMinutes(new Date(ts), tz) * 60_000;
  return new Date(ts);
}

/**
 * Parse an ISO-8601 date or date-time. A value with no offset is read as wall-clock
 * time in `tz` (schema.org and many feeds omit it). Returns null when unparseable.
 */
export function parseLocalIso(value: string, tz = DEFAULT_TZ): Date | null {
  const s = value.trim();
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?)?\s*(Z|[+-]\d{2}:?\d{2})?$/i.exec(s);
  if (!m) return null;
  const [, y, mo, d, h, mi, sec, off] = m;
  if (off) {
    const date = new Date(
      `${y}-${mo}-${d}T${h ?? "00"}:${mi ?? "00"}:${sec ?? "00"}${off.toUpperCase() === "Z" ? "Z" : off.length === 5 ? `${off.slice(0, 3)}:${off.slice(3)}` : off}`,
    );
    return Number.isNaN(date.getTime()) ? null : date;
  }
  const date = zonedTimeToUtc(Number(y), Number(mo), Number(d), Number(h ?? 0), Number(mi ?? 0), tz);
  if (sec) date.setUTCSeconds(Number(sec));
  return date;
}

/** Whether an ISO string carries a time of day (vs. a bare date). */
export function hasTime(value: string): boolean {
  return /\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(value);
}

/**
 * Parse US-style "12/19/26" + "3:30 P.M." (Free Library RSS) as wall-clock time in `tz`.
 * Two-digit years are 2000-based.
 */
export function parseUsDateTime(date: string, time: string | undefined, tz = DEFAULT_TZ): Date | null {
  const dm = /^\s*(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})\s*$/.exec(date);
  if (!dm) return null;
  const year = dm[3]!.length === 2 ? 2000 + Number(dm[3]) : Number(dm[3]);
  let h = 0;
  let mi = 0;
  if (time) {
    const tm = /^\s*(\d{1,2})(?::(\d{2}))?\s*([AaPp])\.?\s*[Mm]\.?\s*$/.exec(time);
    if (tm) {
      h = Number(tm[1]) % 12;
      mi = Number(tm[2] ?? 0);
      if (tm[3]!.toLowerCase() === "p") h += 12;
    } else if (/noon/i.test(time)) {
      h = 12;
    }
  }
  return zonedTimeToUtc(year, Number(dm[1]), Number(dm[2]), h, mi, tz);
}

/** Midnight here is how sources without a time of day ("time to be announced") are stored. */
export function hasUnknownTime(at: Date, tz = DEFAULT_TZ): boolean {
  return (at.getTime() / 60_000 + tzOffsetMinutes(at, tz)) % 1440 === 0;
}
