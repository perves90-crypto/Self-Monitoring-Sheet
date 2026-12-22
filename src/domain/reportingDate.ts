/**
 * SO reporting day follows Bangladesh business time: the reporting date rolls
 * forward at 09:00 Asia/Dhaka, not at midnight.
 */
const DHAKA_TIME_ZONE = 'Asia/Dhaka';
const dateFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: DHAKA_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});
const hourFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: DHAKA_TIME_ZONE,
  hour: '2-digit',
  hourCycle: 'h23',
});

export function getReportingDate(now: Date = new Date()): string {
  const parts = dateFormatter.formatToParts(now);
  const year = Number(parts.find((part) => part.type === 'year')?.value);
  const month = Number(parts.find((part) => part.type === 'month')?.value);
  const day = Number(parts.find((part) => part.type === 'day')?.value);
  const hour = Number(hourFormatter.format(now));
  const businessDate = new Date(Date.UTC(year, month - 1, day - (hour < 9 ? 1 : 0)));
  return businessDate.toISOString().slice(0, 10);
}

export function getPreviousReportingDate(reportingDate: string): string {
  const date = new Date(`${reportingDate}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() - 1);
  return date.toISOString().slice(0, 10);
}
