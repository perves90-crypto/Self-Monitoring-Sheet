/** Pure Asia/Dhaka SO reminder-window helpers. Window is 20:00 inclusive to 09:00 exclusive. */
export function isWithinSoReminderWindow(hour: number, minute: number): boolean {
  const current = hour * 60 + minute;
  return current >= 20 * 60 || current < 9 * 60;
}

/** Minutes elapsed since 20:00, including the after-midnight segment. */
export function soReminderElapsedMinutes(hour: number, minute: number): number {
  const current = hour * 60 + minute;
  return current >= 20 * 60 ? current - 20 * 60 : current + 4 * 60;
}

export type ReminderStage = "normal" | "urgent" | "final_warning";

/** Approved escalation stages: Normal <30m, Urgent 30–59m, Final Warning >=60m. */
export function getSoReminderStage(elapsedMinutes: number): { stage: ReminderStage; stageElapsedMinutes: number } {
  const elapsed = Math.max(0, Math.floor(elapsedMinutes));
  if (elapsed >= 60) return { stage: "final_warning", stageElapsedMinutes: elapsed - 60 };
  if (elapsed >= 30) return { stage: "urgent", stageElapsedMinutes: elapsed - 30 };
  return { stage: "normal", stageElapsedMinutes: elapsed };
}
