package com.tkfood.selfmonitoring;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.util.Log;

public class ImsBootReceiver extends BroadcastReceiver {
    private static final String TAG = "IMSBootReceiver";

    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null) return;
        String action = intent.getAction();
        boolean restoreAfterRestart = Intent.ACTION_BOOT_COMPLETED.equals(action)
                || Intent.ACTION_MY_PACKAGE_REPLACED.equals(action);
        boolean exactAlarmPermissionGranted = android.app.AlarmManager.ACTION_SCHEDULE_EXACT_ALARM_PERMISSION_STATE_CHANGED.equals(action);
        if (!restoreAfterRestart && !exactAlarmPermissionGranted) return;

        SharedPreferences prefs = context.getSharedPreferences("ims_native_secure", Context.MODE_PRIVATE);
        if (!prefs.getBoolean("poll_enabled", false)) return;

        // Android clears alarms on reboot and may cancel exact alarms when access
        // is revoked. Re-arm after reboot/app replacement or when exact-alarm access
        // is granted; the server chooses the next policy-aligned polling interval.
        ImsAlertReceiver.schedule(context, 1);
        Log.i(TAG, "IMS background alert polling restored after " + action);
    }
}
