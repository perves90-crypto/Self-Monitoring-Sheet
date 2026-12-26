package com.tkfood.selfmonitoring;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.Service;
import android.content.pm.ServiceInfo;
import android.os.IBinder;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import android.os.PowerManager;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.util.Log;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class ImsAlertService extends Service {
    private static final String TAG = "IMSAlertReceiver";
    private static final String CHANNEL_ID = "ims_background_voice";
    private static final int NOTIFICATION_ID = 7302;
    private static final ExecutorService EXECUTOR = Executors.newSingleThreadExecutor();
    private final Object pollLock = new Object();
    private boolean pollInProgress;
    private int latestStartId;
    private PowerManager.WakeLock wakeLock;

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        createNotificationChannel();
        Notification.Builder notificationBuilder;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            notificationBuilder = new Notification.Builder(this, CHANNEL_ID);
        } else {
            notificationBuilder = new Notification.Builder(this).setPriority(Notification.PRIORITY_LOW);
        }
        Notification notification = notificationBuilder
            .setSmallIcon(android.R.drawable.ic_dialog_info)
            .setContentTitle("Self Monitoring System")
            .setContentText("IMS reminder service is checking for scheduled voice alerts.")
            .setOngoing(true)
            .setCategory(Notification.CATEGORY_SERVICE)
            .build();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC);
        } else {
            startForeground(NOTIFICATION_ID, notification);
        }
        PowerManager power = (PowerManager) getSystemService(Context.POWER_SERVICE);
        if (wakeLock == null && power != null) {
            wakeLock = power.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "SelfMonitoring:IMSAlertService");
            wakeLock.acquire(30L * 60L * 1000L);
        }
        Context app = getApplicationContext();
        if (intent != null && intent.getBooleanExtra("ims_test_voice_alert", false)) {
            EXECUTOR.execute(() -> {
                try {
                    String testId = "voice-test-" + java.util.UUID.randomUUID();
                    String english = "This is a test of your IMS voice alert settings. Your Android text to speech is working.";
                    String bangla = "এটি আপনার IMS ভয়েস অ্যালার্ট সেটিংসের পরীক্ষা। আপনার অ্যান্ড্রয়েড টেক্সট টু স্পিচ কাজ করছে।";
                    JSONObject payload = new JSONObject().put("title", "IMS Voice Alert Test").put("message", english);
                    postAlertNotification(app, new JSONObject().put("id", testId).put("payload", payload));
                    if (speakOfflineMessages(app, english, bangla, testId)) {
                        app.getSharedPreferences("ims_native_secure", Context.MODE_PRIVATE)
                            .edit().putString("last_voice_test_at", new java.text.SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US).format(new java.util.Date())).commit();
                    }
                } catch (Exception e) {
                    Log.w(TAG, "IMS voice test failed.", e);
                } finally {
                    stopSelfResult(startId);
                }
            });
            return START_NOT_STICKY;
        }
        synchronized (pollLock) {
            latestStartId = startId;
            if (pollInProgress) {
                Log.i(TAG, "IMS poll already running; coalescing duplicate service start.");
                return START_NOT_STICKY;
            }
            pollInProgress = true;
        }
        EXECUTOR.execute(() -> {
            try {
                poll(app);
            } catch (Exception e) {
                String message = e.getMessage() == null ? "" : e.getMessage();
                if (message.contains("ALERT_AUTH_REVOKED")) {
                    // A revoked credential means this installation is no longer authorized.
                    // Never keep an old employee/SO offline reminder schedule active.
                    app.getSharedPreferences("ims_native_secure", Context.MODE_PRIVATE).edit()
                        .putBoolean("poll_enabled", false)
                        .remove("offline_reminder_schedule")
                        .apply();
                    Log.w(TAG, "IMS alert credential is invalid or expired; background polling stopped and cached offline schedule cleared.", e);
                } else {
                    try {
                        JSONObject deviceInfo = new JSONObject(new ImsNativeBridge(app).getDeviceInfo());
                        if (!deviceInfo.optBoolean("internetReachable", true)) {
                            notifyConnectivityState(app, false);
                            speakOfflineReminderIfDue(app);
                        }
                    } catch (Exception offlineError) {
                        Log.w(TAG, "Offline IMS reminder fallback could not run.", offlineError);
                    }
                    Log.w(TAG, "IMS alert poll failed; retrying in five minutes.", e);
                    ImsAlertReceiver.schedule(app, 5);
                }
            } finally {
                int completedStartId;
                synchronized (pollLock) {
                    pollInProgress = false;
                    completedStartId = latestStartId;
                }
                stopSelfResult(completedStartId);
            }
        });
        return START_NOT_STICKY;
    }

    private void createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(
                CHANNEL_ID, "IMS Background Voice Alerts", NotificationManager.IMPORTANCE_LOW
            );
            channel.setDescription("Keeps scheduled IMS reminder checks visible while they run.");
            NotificationManager manager = getSystemService(NotificationManager.class);
            if (manager != null) manager.createNotificationChannel(channel);
        }
    }

    @Override public IBinder onBind(Intent intent) { return null; }

    @Override
    public void onDestroy() {
        if (wakeLock != null && wakeLock.isHeld()) wakeLock.release();
        stopForeground(true);
        super.onDestroy();
    }

    private void poll(Context context) throws Exception {
        SharedPreferences prefs = context.getSharedPreferences("ims_native_secure", Context.MODE_PRIVATE);
        String credential = ImsNativeBridge.readCredential(context);
        String supabaseUrl = prefs.getString("supabase_url", "");
        String anonKey = prefs.getString("supabase_anon_key", "");
        if (credential == null || supabaseUrl.isEmpty() || anonKey.isEmpty()) {
            prefs.edit().putBoolean("poll_enabled", false).apply();
            return;
        }
        String localExpiry = prefs.getString("alert_credential_expires_at", "");
        long expiryMillis = 0L;
        try {
            if (!localExpiry.isEmpty()) {
                java.text.SimpleDateFormat expiryFormat = new java.text.SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US);
                expiryFormat.setTimeZone(java.util.TimeZone.getTimeZone("UTC"));
                java.util.Date parsedExpiry = expiryFormat.parse(localExpiry);
                if (parsedExpiry != null) expiryMillis = parsedExpiry.getTime();
            }
        } catch (Exception ignored) { expiryMillis = 0L; }
        if (expiryMillis == 0L || expiryMillis <= System.currentTimeMillis() + 30L * 24L * 60L * 60L * 1000L) {
            JSONObject renewal = post(context, supabaseUrl + "/functions/v1/ims-alert-service", anonKey, credential,
                new JSONObject().put("operation", "renew_credential"));
            String renewedExpiry = renewal.optString("expiresAt", "");
            if (renewedExpiry.isEmpty()) throw new IllegalStateException("The alert credential renewal response was incomplete.");
            prefs.edit().putString("alert_credential_expires_at", renewedExpiry).apply();
        }
        JSONObject pollPayload = new JSONObject(new ImsNativeBridge(context).getDeviceInfo());
        pollPayload.put("operation", "poll");
        JSONObject result = post(context, supabaseUrl + "/functions/v1/ims-alert-service", anonKey, credential, pollPayload);
        notifyConnectivityState(context, true);
        // A successful server poll is authoritative. If the current device role,
        // org scope, calendar, or policy has no SO offline schedule, discard any
        // previously cached schedule so an old employee/SO context cannot linger.
        JSONObject offlineSchedule = result.optJSONObject("offlineSchedule");
        if (offlineSchedule != null) {
            prefs.edit().putString("offline_reminder_schedule", offlineSchedule.toString()).apply();
        } else {
            prefs.edit().remove("offline_reminder_schedule").apply();
        }
        JSONArray alerts = result.optJSONArray("alerts");
        if (alerts != null && alerts.length() > 0) speakAlerts(context, supabaseUrl, anonKey, credential, alerts);
        int next = result.optInt("nextPollMinutes", prefs.getInt("poll_interval_minutes", 10));
        if (next > 0) ImsAlertReceiver.schedule(context, Math.max(1, Math.min(1440, next)));
        else ImsAlertReceiver.cancel(context);
    }

    private void notifyConnectivityState(Context context, boolean connected) {
        SharedPreferences prefs = context.getSharedPreferences("ims_native_secure", Context.MODE_PRIVATE);
        String episode = prefs.getString("network_offline_episode_id", "");
        if (!connected) {
            if (!episode.isEmpty()) return;
            episode = java.util.UUID.randomUUID().toString();
            prefs.edit().putString("network_offline_episode_id", episode).commit();
            String english = "Internet connection lost. IMS reminders will continue locally. Synchronization will resume when internet returns.";
            String bangla = "ইন্টারনেট সংযোগ বিচ্ছিন্ন হয়েছে। IMS রিমাইন্ডার স্থানীয়ভাবে চলবে। সংযোগ ফিরে এলে সিঙ্ক্রোনাইজেশন পুনরায় শুরু হবে।";
            try {
                JSONObject payload = new JSONObject().put("title", "IMS Internet Disconnected").put("message", english);
                postAlertNotification(context, new JSONObject().put("id", "network-offline-" + episode).put("payload", payload));
                speakOfflineMessages(context, english, bangla, "network-offline-" + episode);
            } catch (Exception e) { Log.w(TAG, "Could not show local network-disconnect alert.", e); }
            return;
        }
        if (episode.isEmpty()) return;
        String english = "Internet connection restored. IMS device synchronization can resume.";
        String bangla = "ইন্টারনেট সংযোগ ফিরে এসেছে। IMS ডিভাইস সিঙ্ক্রোনাইজেশন পুনরায় শুরু করা যাবে।";
        try {
            JSONObject payload = new JSONObject().put("title", "IMS Internet Restored").put("message", english);
            postAlertNotification(context, new JSONObject().put("id", "network-restored-" + episode).put("payload", payload));
            speakOfflineMessages(context, english, bangla, "network-restored-" + episode);
        } catch (Exception e) { Log.w(TAG, "Could not show local network-restored alert.", e); }
        prefs.edit().remove("network_offline_episode_id").commit();
    }

    private void speakOfflineReminderIfDue(Context context) {
        try {
            SharedPreferences prefs = context.getSharedPreferences("ims_native_secure", Context.MODE_PRIVATE);
            JSONObject schedule = new JSONObject(prefs.getString("offline_reminder_schedule", "{}"));
            if (!schedule.optBoolean("workingDay", false) || schedule.optBoolean("submitted", true)) return;
            String reportDate = schedule.optString("reportingDate", "");
            String soUnitId = schedule.optString("soUnitId", "");
            int interval = Math.max(5, Math.min(60, schedule.optInt("intervalMinutes", 10)));
            String employeeName = schedule.optString("employeeName", "Sales Officer");
            if (reportDate.isEmpty()) return;

            JSONObject deviceInfo = new JSONObject(new ImsNativeBridge(context).getDeviceInfo());
            JSONArray locallySubmitted = deviceInfo.optJSONArray("offlineSubmittedReportDates");
            if (locallySubmitted != null) {
                for (int i = 0; i < locallySubmitted.length(); i++) {
                    JSONObject item = locallySubmitted.optJSONObject(i);
                    if (item != null && reportDate.equals(item.optString("reportDate"))
                            && soUnitId.equals(item.optString("soUnitId"))) return;
                }
            }

            java.util.Calendar now = java.util.Calendar.getInstance(java.util.TimeZone.getTimeZone("Asia/Dhaka"));
            int hour = now.get(java.util.Calendar.HOUR_OF_DAY);
            int minute = now.get(java.util.Calendar.MINUTE);
            String currentReportDate;
            java.text.SimpleDateFormat dateFormat = new java.text.SimpleDateFormat("yyyy-MM-dd", Locale.US);
            dateFormat.setTimeZone(java.util.TimeZone.getTimeZone("Asia/Dhaka"));
            if (hour >= 20) currentReportDate = dateFormat.format(now.getTime());
            else if (hour < 9) {
                now.add(java.util.Calendar.DAY_OF_MONTH, -1);
                currentReportDate = dateFormat.format(now.getTime());
            } else return;
            if (!reportDate.equals(currentReportDate)) return;

            int elapsed = hour >= 20 ? hour * 60 + minute - 1200 : hour * 60 + minute + 240;
            int slot = Math.max(0, elapsed / interval);
            String slotKey = reportDate + ":" + slot;
            if (slotKey.equals(prefs.getString("offline_reminder_last_voice_slot", ""))) return;

            String english = "Reminder. " + employeeName + ", your IMS entry for " + reportDate + " has not been submitted. Please complete your IMS entry now.";
            String bangla = "প্রিয় " + employeeName + ", " + reportDate + " তারিখের IMS এখনো জমা হয়নি। অনুগ্রহ করে IMS এন্ট্রি সম্পন্ন করুন.";
            String jobId = "offline-" + reportDate + "-" + slot;
            JSONObject payload = new JSONObject().put("title", "IMS Submission Reminder").put("message", english);
            JSONObject job = new JSONObject().put("id", jobId).put("payload", payload);
            postAlertNotification(context, job);
            if (speakOfflineMessages(context, english, bangla, jobId)) {
                prefs.edit().putString("offline_reminder_last_voice_slot", slotKey).commit();
            }
        } catch (Exception e) {
            Log.w(TAG, "Could not evaluate cached offline IMS reminder.", e);
        }
    }

    private boolean speakOfflineMessages(Context context, String english, String bangla, String prefix) {
        java.util.concurrent.CountDownLatch initialized = new java.util.concurrent.CountDownLatch(1);
        final TextToSpeech[] holder = new TextToSpeech[1];
        final int[] status = new int[] { TextToSpeech.ERROR };
        android.os.Handler main = new android.os.Handler(context.getMainLooper());
        main.post(() -> holder[0] = new TextToSpeech(context, result -> {
            status[0] = result;
            initialized.countDown();
        }));
        try {
            if (!initialized.await(12, java.util.concurrent.TimeUnit.SECONDS)
                    || holder[0] == null || status[0] != TextToSpeech.SUCCESS) return false;
            TextToSpeech engine = holder[0];
            SharedPreferences voicePrefs = context.getSharedPreferences("ims_native_secure", Context.MODE_PRIVATE);
            String voiceLanguage = voicePrefs.getString("voice_language", "both");
            String voiceGender = voicePrefs.getString("voice_gender", "system");
            boolean speakEnglish = "english".equals(voiceLanguage) || "both".equals(voiceLanguage);
            boolean speakBangla = "bangla".equals(voiceLanguage) || "both".equals(voiceLanguage);
            java.util.concurrent.ConcurrentHashMap<String,java.util.concurrent.CountDownLatch> waiters = new java.util.concurrent.ConcurrentHashMap<>();
            java.util.concurrent.ConcurrentHashMap<String,Boolean> outcomes = new java.util.concurrent.ConcurrentHashMap<>();
            engine.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                private void finish(String id, boolean delivered) {
                    outcomes.put(id, delivered);
                    java.util.concurrent.CountDownLatch latch = waiters.get(id);
                    if (latch != null) latch.countDown();
                }
                @Override public void onStart(String id) { }
                @Override public void onDone(String id) { finish(id, true); }
                @Override public void onError(String id) { finish(id, false); }
            });
            boolean delivered = false;
            if (speakEnglish && setPreferredLanguage(engine, Locale.ENGLISH, voiceGender) >= TextToSpeech.LANG_AVAILABLE) {
                String id = prefix + "-offline-en";
                java.util.concurrent.CountDownLatch done = new java.util.concurrent.CountDownLatch(1);
                waiters.put(id, done);
                if (engine.speak(english, TextToSpeech.QUEUE_FLUSH, null, id) != TextToSpeech.ERROR
                        && done.await(30, java.util.concurrent.TimeUnit.SECONDS)) delivered = Boolean.TRUE.equals(outcomes.get(id));
                waiters.remove(id);
            }
            Locale bn = new Locale("bn", "BD");
            if (speakBangla && setPreferredLanguage(engine, bn, voiceGender) >= TextToSpeech.LANG_AVAILABLE) {
                String id = prefix + "-offline-bn";
                java.util.concurrent.CountDownLatch done = new java.util.concurrent.CountDownLatch(1);
                waiters.put(id, done);
                if (engine.speak(bangla, TextToSpeech.QUEUE_FLUSH, null, id) != TextToSpeech.ERROR
                        && done.await(30, java.util.concurrent.TimeUnit.SECONDS)) delivered = Boolean.TRUE.equals(outcomes.get(id)) || delivered;
                waiters.remove(id);
            }
            main.post(engine::shutdown);
            return delivered;
        } catch (Exception e) {
            if (holder[0] != null) main.post(holder[0]::shutdown);
            Log.w(TAG, "Offline IMS TTS attempt failed.", e);
            return false;
        }
    }

    private JSONObject post(Context context, String url, String anonKey, String credential, JSONObject body) throws Exception {
        HttpURLConnection connection = (HttpURLConnection) new URL(url).openConnection();
        try {
            connection.setRequestMethod("POST");
            connection.setConnectTimeout(15000);
            connection.setReadTimeout(20000);
            connection.setDoOutput(true);
            connection.setRequestProperty("Content-Type", "application/json");
            connection.setRequestProperty("apikey", anonKey);
            connection.setRequestProperty("x-ims-device-credential", credential);
            JSONObject proof = new JSONObject(new ImsNativeBridge(context).signDeviceRequest());
            connection.setRequestProperty("x-client-info", "ims-device-proof="
                + proof.optString("installationId", "") + "."
                + proof.optString("timestamp", "") + "."
                + proof.optString("signature", ""));
            try (OutputStream out = connection.getOutputStream()) {
                out.write(body.toString().getBytes(StandardCharsets.UTF_8));
            }
            int code = connection.getResponseCode();
            InputStream stream = code >= 200 && code < 300
                ? connection.getInputStream() : connection.getErrorStream();
            StringBuilder text = new StringBuilder();
            if (stream == null) {
                throw new IllegalStateException("Alert API returned HTTP " + code + " without a response body.");
            }
            try (BufferedReader reader = new BufferedReader(new InputStreamReader(stream, StandardCharsets.UTF_8))) {
                String line;
                while ((line = reader.readLine()) != null) text.append(line);
            }
            if (code == 401 || code == 403) {
                throw new IllegalStateException("ALERT_AUTH_REVOKED: " + code);
            }
            if (code < 200 || code >= 300) {
                throw new IllegalStateException("Alert API returned " + code + ": " + text);
            }
            return new JSONObject(text.toString());
        } finally {
            connection.disconnect();
        }
    }

    private String postAlertNotification(Context context, JSONObject job) {
        String jobId = job.optString("id", "");
        if (jobId.isEmpty()) return "failed";
        // Persist notification completion per escalation job. Voice retries must
        // never post the same Android notification again after it was shown.
        SharedPreferences deliveryPrefs = context.getSharedPreferences("ims_alert_delivery", Context.MODE_PRIVATE);
        java.util.Set<String> deliveredNotifications = new java.util.HashSet<>(
            deliveryPrefs.getStringSet("notification_delivered_job_ids", java.util.Collections.emptySet()));
        if (deliveredNotifications.contains(jobId)) return "delivered";
        JSONObject payload = job.optJSONObject("payload");
        String title = payload == null ? "IMS Device Alert" : payload.optString("title", "IMS Device Alert");
        String message = payload == null ? "An IMS device alert requires your attention." : payload.optString("message", "An IMS device alert requires your attention.");
        if (Build.VERSION.SDK_INT >= 33 && context.checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS)
                != android.content.pm.PackageManager.PERMISSION_GRANTED) {
            return "permission_blocked";
        }
        try {
            final String alertChannel = "ims_critical_alerts";
            NotificationManager manager = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
            if (manager == null) return "failed";
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                NotificationChannel channel = new NotificationChannel(
                    alertChannel, "IMS Device Alerts", NotificationManager.IMPORTANCE_HIGH
                );
                channel.setDescription("Urgent IMS device health and escalation alerts.");
                channel.enableVibration(true);
                channel.setVibrationPattern(new long[] {0, 500, 250, 500, 250, 700});
                manager.createNotificationChannel(channel);
                NotificationChannel currentChannel = manager.getNotificationChannel(alertChannel);
                if (currentChannel == null || currentChannel.getImportance() == NotificationManager.IMPORTANCE_NONE) {
                    return "permission_blocked";
                }
            }
            if (Build.VERSION.SDK_INT >= 24 && !manager.areNotificationsEnabled()) return "permission_blocked";
            Intent openApp = new Intent(context, MainActivity.class);
            openApp.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            PendingIntent content = PendingIntent.getActivity(context,
                (jobId.hashCode() & 0x7fffffff), openApp,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
            Notification.Builder builder = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                ? new Notification.Builder(context, alertChannel)
                : new Notification.Builder(context).setPriority(Notification.PRIORITY_HIGH);
            Notification notification = builder
                .setSmallIcon(android.R.drawable.ic_dialog_alert)
                .setContentTitle(title)
                .setContentText(message)
                .setStyle(new Notification.BigTextStyle().bigText(message))
                .setContentIntent(content)
                .setAutoCancel(true)
                .setCategory(Notification.CATEGORY_ALARM)
                .setDefaults(Notification.DEFAULT_ALL)
                .build();
            manager.notify(jobId.hashCode() & 0x7fffffff, notification);
            deliveredNotifications.add(jobId);
            boolean persisted = deliveryPrefs.edit().putStringSet("notification_delivered_job_ids", deliveredNotifications).commit();
            if (!persisted) Log.w(TAG, "Notification was shown but its duplicate-suppression receipt could not be synchronously persisted.");
            return "delivered";
        } catch (SecurityException e) {
            Log.w(TAG, "Android blocked IMS alert notification.", e);
            return "permission_blocked";
        } catch (Exception e) {
            Log.w(TAG, "Could not post IMS alert notification.", e);
            return "failed";
        }
    }

    private int setPreferredLanguage(TextToSpeech engine, Locale locale, String gender) {
        int languageStatus = engine.setLanguage(locale);
        if (languageStatus < TextToSpeech.LANG_AVAILABLE || "system".equals(gender)) return languageStatus;
        try {
            for (android.speech.tts.Voice voice : engine.getVoices()) {
                if (voice == null || voice.getLocale() == null
                        || !locale.getLanguage().equals(voice.getLocale().getLanguage())) continue;
                String name = voice.getName().toLowerCase(Locale.ROOT);
                boolean matches = "female".equals(gender) ? name.contains("female")
                    : name.contains("male") && !name.contains("female");
                if (matches) {
                    engine.setVoice(voice);
                    return languageStatus;
                }
            }
        } catch (Exception e) {
            Log.w(TAG, "Requested TTS voice type is unavailable; using the installed system default.", e);
        }
        return languageStatus;
    }

    private void speakAlerts(Context context, String url, String anonKey, String credential, JSONArray alerts) throws Exception {
        java.util.ArrayList<JSONObject> validJobs = new java.util.ArrayList<>();
        for (int i = 0; i < alerts.length(); i++) {
            JSONObject job = alerts.optJSONObject(i);
            JSONObject payload = job == null ? null : job.optJSONObject("payload");
            if (job != null && payload != null && !payload.optString("message", "").isEmpty()) validJobs.add(job);
        }
        if (validJobs.isEmpty()) return;

        java.util.concurrent.CountDownLatch initialized = new java.util.concurrent.CountDownLatch(1);
        final TextToSpeech[] holder = new TextToSpeech[1];
        final int[] initializationStatus = new int[] { TextToSpeech.ERROR };
        android.os.Handler main = new android.os.Handler(context.getMainLooper());
        main.post(() -> holder[0] = new TextToSpeech(context, status -> {
            initializationStatus[0] = status;
            initialized.countDown();
        }));
        if (!initialized.await(12, java.util.concurrent.TimeUnit.SECONDS)
                || holder[0] == null || initializationStatus[0] != TextToSpeech.SUCCESS) {
            for (JSONObject job : validJobs) {
                String notificationResult = postAlertNotification(context, job);
                record(context, url, anonKey, credential, job.optString("id", ""), "local_notification",
                    notificationResult, "TTS unavailable; notification fallback attempted.");
            }
            recordAll(context, url, anonKey, credential, alerts, "failed", "Android Text-to-Speech engine could not initialize.");
            if (holder[0] != null) main.post(holder[0]::shutdown);
            return;
        }

        TextToSpeech engine = holder[0];
        SharedPreferences voicePrefs = context.getSharedPreferences("ims_native_secure", Context.MODE_PRIVATE);
        String voiceLanguage = voicePrefs.getString("voice_language", "both");
        String voiceGender = voicePrefs.getString("voice_gender", "system");
        boolean speakEnglish = "english".equals(voiceLanguage) || "both".equals(voiceLanguage);
        boolean speakBangla = "bangla".equals(voiceLanguage) || "both".equals(voiceLanguage);
        java.util.concurrent.ConcurrentHashMap<String,java.util.concurrent.CountDownLatch> waiters = new java.util.concurrent.ConcurrentHashMap<>();
        java.util.concurrent.ConcurrentHashMap<String,String> outcomes = new java.util.concurrent.ConcurrentHashMap<>();
        engine.setOnUtteranceProgressListener(new UtteranceProgressListener() {
            private void finish(String id, String outcome) {
                outcomes.put(id, outcome);
                java.util.concurrent.CountDownLatch waiter = waiters.get(id);
                if (waiter != null) waiter.countDown();
            }
            @Override public void onStart(String id) { }
            @Override public void onDone(String id) { finish(id, "delivered"); }
            @Override public void onError(String id) { finish(id, "failed"); }
        });

        for (JSONObject job : validJobs) {
            String jobId = job.optString("id", "");
            JSONObject payload = job.optJSONObject("payload");
            String message = payload == null ? "" : payload.optString("message", "");
            String messageBn = payload == null ? "" : payload.optString("message_bn", "");
            String notificationResult = postAlertNotification(context, job);
            record(context, url, anonKey, credential, jobId, "local_notification", notificationResult, "IMS escalation notification delivery result.");
            boolean englishDelivered = false;
            boolean banglaDelivered = false;

            boolean timedOut = false;
            int englishLanguage = speakEnglish ? setPreferredLanguage(engine, Locale.ENGLISH, voiceGender) : TextToSpeech.LANG_NOT_SUPPORTED;
            if (speakEnglish && englishLanguage >= TextToSpeech.LANG_AVAILABLE) {
                String utteranceId = jobId + "-en";
                java.util.concurrent.CountDownLatch done = new java.util.concurrent.CountDownLatch(1);
                waiters.put(utteranceId, done);
                if (engine.speak(message, TextToSpeech.QUEUE_FLUSH, null, utteranceId) != TextToSpeech.ERROR) {
                    boolean completed = done.await(60, java.util.concurrent.TimeUnit.SECONDS);
                    englishDelivered = "delivered".equals(outcomes.get(utteranceId));
                    if (!completed) {
                        timedOut = true;
                        engine.stop();
                    }
                }
                waiters.remove(utteranceId);
            }

            // Do not queue the second language if the first utterance timed out:
            // stop() cancels the stuck utterance and prevents overlapping speech on retry.
            if (!timedOut && speakBangla && !messageBn.isEmpty()) {
                Locale bangla = new Locale("bn", "BD");
                int banglaLanguage = setPreferredLanguage(engine, bangla, voiceGender);
                if (banglaLanguage >= TextToSpeech.LANG_AVAILABLE) {
                    String utteranceId = jobId + "-bn";
                    java.util.concurrent.CountDownLatch done = new java.util.concurrent.CountDownLatch(1);
                    waiters.put(utteranceId, done);
                    if (engine.speak(messageBn, TextToSpeech.QUEUE_FLUSH, null, utteranceId) != TextToSpeech.ERROR) {
                        boolean completed = done.await(60, java.util.concurrent.TimeUnit.SECONDS);
                        banglaDelivered = "delivered".equals(outcomes.get(utteranceId));
                        if (!completed) {
                            timedOut = true;
                            engine.stop();
                        }
                    }
                    waiters.remove(utteranceId);
                }
            }

            String result = englishDelivered || banglaDelivered ? "delivered" : "failed";
            String reason = timedOut
                ? (englishDelivered || banglaDelivered
                    ? "TTS timed out after one language completed; remaining speech was cancelled."
                    : "TTS timed out; the active utterance was cancelled to prevent overlapping retry speech.")
                : englishDelivered && banglaDelivered
                    ? "English and Bangla local TTS completed."
                    : englishDelivered
                        ? "English local TTS completed; Bangla TTS is unavailable or did not complete on this device."
                        : banglaDelivered
                            ? "Bangla local TTS completed; English TTS did not complete."
                            : "Neither English nor Bangla local TTS completed successfully.";
            record(context, url, anonKey, credential, jobId, "local_tts", result, reason);
        }
        main.post(engine::shutdown);
    }
    private void recordAll(Context context, String url, String anonKey, String credential, JSONArray alerts, String result, String reason) {
        for (int i = 0; i < alerts.length(); i++) {
            JSONObject job = alerts.optJSONObject(i);
            if (job != null) record(context, url, anonKey, credential, job.optString("id", ""), "local_tts", result, reason);
        }
    }
    private void record(Context context, String url, String anonKey, String credential, String jobId, String channel, String result, String reason) {
        if (jobId == null || jobId.isEmpty()) return;
        try {
            post(context, url + "/functions/v1/ims-alert-service", anonKey, credential,
                new JSONObject().put("operation", "record_delivery").put("jobId", jobId)
                    .put("channel", channel).put("result", result).put("reason", reason));
        } catch (Exception e) { Log.w(TAG, "Could not record local TTS delivery.", e); }
    }
}
