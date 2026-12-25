export {};

declare global {
  interface Window {
    ImsNative?: {
      getDeviceInfo: () => string;
      storeAlertCredential: (json: string) => string;
      schedulePoll: (json: string) => string;
      requestExactAlarmPermission: () => string;
      getRegistrationSecret: () => string;
      signDeviceRequest: () => string;
      openNotificationSettings: () => string;
      openBatteryOptimizationSettings: () => string;
      openTtsSettings: () => string;
    };
  }
}
