/** Pure Asia/Dhaka SO reminder-window helpers. Window is 20:00 inclusive to 09:00 exclusive. */
export function isWithinSoReminderWindow(hour: number, minute: number): boolean {
  const current = hour * 60 + minute;
  return current >= 20 * 60 || current < 9 * 60;
}

/** Minutes elapsed since 20:00, including the after-midnight segment. */
export function soReminderElapsedMinutes(hour: number, minute: number): number {
  const current = hour * 60 + minute;
  return current >= 20 * 60 ? current - 20 * 60 : current + 5 * 60;
}
