package com.tkfood.selfmonitoring;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;

public class ImsBootReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        SharedPreferences prefs = context.getSharedPreferences("ims_native_secure", Context.MODE_PRIVATE);
        if (!prefs.getBoolean("poll_enabled", false)) return;
        int interval = Math.max(1, prefs.getInt("poll_interval_minutes", 10));
        ImsAlertReceiver.schedule(context, interval);
    }
}
