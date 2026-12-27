package com.tkfood.selfmonitoring;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import android.util.Log;

/** Delivers the alarm to the foreground service; polling and TTS live only in ImsAlertService. */
public class ImsAlertReceiver extends BroadcastReceiver {
    private static final String TAG = "IMSAlertReceiver";
    private static final String ACTION = "com.tkfood.selfmonitoring.POLL_IMS_ALERTS";

    static PendingIntent pendingIntent(Context context) {
        Intent intent = new Intent(context, ImsAlertReceiver.class).setAction(ACTION);
        return PendingIntent.getBroadcast(context, 7301, intent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    public static void schedule(Context context, int minutes) {
        AlarmManager alarm = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (alarm == null) return;
        long trigger = System.currentTimeMillis() + Math.max(1, minutes) * 60_000L;
        PendingIntent pending = pendingIntent(context);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && alarm.canScheduleExactAlarms()) {
            alarm.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, trigger, pending);
        } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            alarm.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, trigger, pending);
        } else {
            alarm.setExact(AlarmManager.RTC_WAKEUP, trigger, pending);
        }
    }

    public static void cancel(Context context) {
        AlarmManager alarm = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (alarm != null) alarm.cancel(pendingIntent(context));
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        SharedPreferences prefs = context.getSharedPreferences("ims_native_secure", Context.MODE_PRIVATE);
        if (!prefs.getBoolean("poll_enabled", false)) return;
        Intent service = new Intent(context, ImsAlertService.class);
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                context.startForegroundService(service);
            } else {
                context.startService(service);
            }
        } catch (IllegalStateException | SecurityException e) {
            Log.w(TAG, "Android did not allow the IMS foreground service to start; retrying.", e);
            schedule(context, 5);
        }
    }
}
