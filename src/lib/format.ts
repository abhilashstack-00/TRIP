export function inr(n: number): string {
  return "₹" + Math.round(n).toLocaleString("en-IN");
}

const dayMonth = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "long", timeZone: "UTC" });
const dayOnly = new Intl.DateTimeFormat("en-IN", { day: "numeric", timeZone: "UTC" });

/** "15 to 18 January", "30 January to 2 February", or "" when there are no dates. */
export function dateRange(start: string | null, end: string | null): string {
  if (!start) return "";
  const s = new Date(start + "T00:00:00Z");
  if (!end || end === start) return dayMonth.format(s);
  const e = new Date(end + "T00:00:00Z");
  const sameMonth = s.getUTCMonth() === e.getUTCMonth() && s.getUTCFullYear() === e.getUTCFullYear();
  return `${sameMonth ? dayOnly.format(s) : dayMonth.format(s)} to ${dayMonth.format(e)}`;
}

/** Number of days in a trip, counting both ends. */
export function tripDays(start: string | null, end: string | null): number | null {
  if (!start || !end) return null;
  const ms = new Date(end + "T00:00:00Z").getTime() - new Date(start + "T00:00:00Z").getTime();
  return Math.round(ms / 86_400_000) + 1;
}

const weekdayDate = new Intl.DateTimeFormat("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

/** "Thu 15 Jan" for day `day` (1-based) of a trip starting on `start`, or "" without a start date. */
export function tripDayDate(start: string | null, day: number): string {
  if (!start) return "";
  const d = new Date(start + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + day - 1);
  return weekdayDate.format(d);
}

const time = new Intl.DateTimeFormat("en-IN", { hour: "numeric", minute: "2-digit" });
export function clock(iso: string): string {
  return time.format(new Date(iso));
}

/** Only allow redirects to paths inside this site. */
export function safeNext(next: string | null): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return "/";
  return next;
}
