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
        if (!Intent.ACTION_BOOT_COMPLETED.equals(action)
                && !Intent.ACTION_MY_PACKAGE_REPLACED.equals(action)) {
            return;
        }

        SharedPreferences prefs = context.getSharedPreferences("ims_native_secure", Context.MODE_PRIVATE);
        if (!prefs.getBoolean("poll_enabled", false)) return;

        // Android clears AlarmManager alarms on reboot. Restore a near-term check;
        // the server response will choose the next policy-aligned polling interval.
        ImsAlertReceiver.schedule(context, 1);
        Log.i(TAG, "IMS background alert polling restored after " + action);
    }
}
