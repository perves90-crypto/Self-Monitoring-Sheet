import { isWithinSoReminderWindow, soReminderElapsedMinutes } from "./schedule.ts";

Deno.test("SO reminder window includes 20:00 and excludes 09:00", () => {
  if (!isWithinSoReminderWindow(20, 0)) throw new Error("20:00 must be included");
  if (!isWithinSoReminderWindow(8, 59)) throw new Error("08:59 must be included");
  if (isWithinSoReminderWindow(9, 0)) throw new Error("09:00 must be excluded");
  if (isWithinSoReminderWindow(19, 59)) throw new Error("19:59 must be excluded");
});

Deno.test("SO reminder elapsed minutes remain continuous across midnight", () => {
  if (soReminderElapsedMinutes(20, 0) !== 0) throw new Error("20:00 must be slot zero");
  if (soReminderElapsedMinutes(23, 59) !== 239) throw new Error("23:59 elapsed value is incorrect");
  if (soReminderElapsedMinutes(0, 0) !== 240) throw new Error("00:00 must continue at minute 240");
  if (soReminderElapsedMinutes(8, 59) !== 779) throw new Error("08:59 elapsed value is incorrect");
});
