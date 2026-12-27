import { getSoReminderStage, isWithinSoReminderWindow, soReminderElapsedMinutes } from "./schedule.ts";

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

Deno.test("approved SO reminder stages switch at 30 and 60 minutes", () => {
  const beforeUrgent = getSoReminderStage(29);
  if (beforeUrgent.stage !== "normal" || beforeUrgent.stageElapsedMinutes !== 29) throw new Error("29 minutes must remain Normal");
  const urgent = getSoReminderStage(30);
  if (urgent.stage !== "urgent" || urgent.stageElapsedMinutes !== 0) throw new Error("30 minutes must enter Urgent");
  const beforeFinal = getSoReminderStage(59);
  if (beforeFinal.stage !== "urgent" || beforeFinal.stageElapsedMinutes !== 29) throw new Error("59 minutes must remain Urgent");
  const final = getSoReminderStage(60);
  if (final.stage !== "final_warning" || final.stageElapsedMinutes !== 0) throw new Error("60 minutes must enter Final Warning");
  if (getSoReminderStage(120).stage !== "final_warning") throw new Error("Final Warning must persist after 60 minutes");
});
