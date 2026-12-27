export type ImsHealthInputs = { reminderServiceAvailable: boolean | null; exactAlarmAllowed: boolean | null; internetReachable: boolean | null; notificationPermission: boolean | null; ttsAvailable: boolean | null; batteryPercent: number | null; backgroundRestricted: boolean | null };
export type ImsHealthResult = { score: number | null; classification: "Excellent" | "Good" | "Warning" | "Critical" | "Unknown"; complete: boolean; breakdown: { reminderService: number | null; internet: number | null; notification: number | null; voice: number | null; batteryBackground: number | null } };
export function calculateImsHealthScore(input: ImsHealthInputs): ImsHealthResult {
 const known = input.reminderServiceAvailable !== null && input.exactAlarmAllowed !== null && input.internetReachable !== null && input.notificationPermission !== null && input.ttsAvailable !== null && input.batteryPercent !== null && input.backgroundRestricted !== null;
 const breakdown = { reminderService: input.reminderServiceAvailable === null || input.exactAlarmAllowed === null ? null : input.reminderServiceAvailable && input.exactAlarmAllowed ? 30 : 0, internet: input.internetReachable === null ? null : input.internetReachable ? 20 : 0, notification: input.notificationPermission === null ? null : input.notificationPermission ? 15 : 0, voice: input.ttsAvailable === null ? null : input.ttsAvailable ? 15 : 0, batteryBackground: input.batteryPercent === null || input.backgroundRestricted === null ? null : input.batteryPercent >= 20 && !input.backgroundRestricted ? 20 : 0 };
 if (!known) return { score: null, classification: "Unknown", complete: false, breakdown };
 const score = breakdown.reminderService! + breakdown.internet! + breakdown.notification! + breakdown.voice! + breakdown.batteryBackground!;
 const classification = score >= 90 ? "Excellent" : score >= 75 ? "Good" : score >= 50 ? "Warning" : "Critical";
 return { score, classification, complete: true, breakdown };
}
