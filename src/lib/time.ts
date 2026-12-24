const DAY_MS = 86_400_000;

export function nowIso(): string {
  return new Date().toISOString();
}

export function localDate(utcIso: string, tz: string): string {
  return toLocalIso(utcIso, tz).slice(0, 10);
}

export function localHour(utcIso: string, tz: string): number {
  return Number(toLocalIso(utcIso, tz).slice(11, 13));
}

export function toLocalIso(utcIso: string, tz: string): string {
  const epoch = Date.parse(utcIso);
  const offset = offsetMs(epoch, tz);
  const wall = new Date(epoch + offset).toISOString().slice(0, 19);
  const minutes = Math.round(Math.abs(offset) / 60_000);
  const hh = String(Math.floor(minutes / 60)).padStart(2, '0');
  const mm = String(minutes % 60).padStart(2, '0');
  return `${wall}${offset < 0 ? '-' : '+'}${hh}:${mm}`;
}

export function localToUtcIso(local: string, tz: string): string | null {
  const wall = parseWall(local);
  if (wall === null) return null;
  const epoch = wallToEpoch(wall, tz);
  return epoch === null ? null : new Date(epoch).toISOString();
}

export function dayBoundsUtc(localDate: string, tz: string): { start: string; end: string } {
  const midnight = parseWall(`${localDate}T00:00`);
  if (midnight === null) throw new RangeError(`invalid date: ${localDate}`);
  const toUtc = (wall: number) =>
    // Some zones skip midnight when daylight saving starts; the day then begins where the clock jumps to.
    new Date(wallToEpoch(wall, tz) ?? wall - offsetMs(wall - DAY_MS, tz)).toISOString();
  return { start: toUtc(midnight), end: toUtc(midnight + DAY_MS) };
}

// "Wall" is a local date and time encoded as if it were UTC.
function parseWall(local: string): number | null {
  const match = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2})(:\d{2})?$/.exec(local);
  if (!match) return null;
  const text = match[1] + (match[2] ?? ':00');
  const wall = Date.parse(`${text}Z`);
  // Date.parse rolls 31 February over to March, so compare with the input.
  return Number.isNaN(wall) || new Date(wall).toISOString().slice(0, 19) !== text ? null : wall;
}

// Returns the earlier instant when the clock repeats a time, and null when it skips it.
function wallToEpoch(wall: number, tz: string): number | null {
  const candidates = [wall - DAY_MS, wall + DAY_MS]
    .map((probe) => wall - offsetMs(probe, tz))
    .filter((epoch) => epoch + offsetMs(epoch, tz) === wall);
  return candidates.length > 0 ? Math.min(...candidates) : null;
}

const formatters = new Map<string, Intl.DateTimeFormat>();

function offsetMs(epoch: number, tz: string): number {
  let formatter = formatters.get(tz);
  if (!formatter) {
    // Building a formatter is costly for the 10 ms CPU limit, so keep one per zone.
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
    });
    formatters.set(tz, formatter);
  }
  const parts: Record<string, number> = {};
  for (const part of formatter.formatToParts(epoch)) parts[part.type] = Number(part.value);
  const wall = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
  return wall - Math.floor(epoch / 1000) * 1000;
}
