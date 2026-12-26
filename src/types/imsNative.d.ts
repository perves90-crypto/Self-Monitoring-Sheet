export {};

declare global {
  interface Window {
    ImsNative?: {
      getDeviceInfo: () => string;
      setVoicePreferences: (json: string) => string;
      testVoiceAlert: () => string;
      markImsSubmittedOffline: (json: string) => string;
      getOfflineSubmissions: () => string;
      confirmImsSubmissionSynced: (json: string) => string;
      rollbackImsSubmittedOffline: (json: string) => string;
      storeAlertCredential: (json: string) => string;
      schedulePoll: (json: string) => string;
      requestExactAlarmPermission: () => string;
      signDeviceRequest: () => string;
      openNotificationSettings: () => string;
      openBatteryOptimizationSettings: () => string;
      openTtsSettings: () => string;
    };
  }
}
