package com.tkfood.selfmonitoring;

import android.app.AlarmManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.Uri;
import android.os.BatteryManager;
import android.os.Build;
import android.os.PowerManager;
import android.provider.Settings;
import android.webkit.JavascriptInterface;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.speech.tts.TextToSpeech;

import org.json.JSONObject;
import org.json.JSONArray;
import org.json.JSONException;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Iterator;

import java.security.KeyStore;
import java.security.SecureRandom;
import java.util.UUID;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;
import javax.crypto.Mac;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;

public class ImsNativeBridge {
    /** Stable JSON representation independent of JSONObject key order. */
    private static String canonicalJson(Object value) throws JSONException {
        if (value instanceof JSONObject) {
            JSONObject object = (JSONObject) value;
            ArrayList<String> keys = new ArrayList<>();
            Iterator<String> iterator = object.keys();
            while (iterator.hasNext()) keys.add(iterator.next());
            Collections.sort(keys);
            StringBuilder result = new StringBuilder("{");
            for (int i = 0; i < keys.size(); i++) {
                if (i > 0) result.append(',');
                String key = keys.get(i);
                result.append(JSONObject.quote(key)).append(':').append(canonicalJson(object.get(key)));
            }
            return result.append('}').toString();
        }
        if (value instanceof JSONArray) {
            JSONArray array = (JSONArray) value;
            StringBuilder result = new StringBuilder("[");
            for (int i = 0; i < array.length(); i++) {
                if (i > 0) result.append(',');
                result.append(canonicalJson(array.get(i)));
            }
            return result.append(']').toString();
        }
        if (value == null || value == JSONObject.NULL) return "null";
        if (value instanceof String) return JSONObject.quote((String) value);
        if (value instanceof Number || value instanceof Boolean) return value.toString();
        throw new JSONException("Unsupported JSON value type: " + value.getClass().getName());
    }
    private static final String PREFS = "ims_native_secure";
    private static final String INSTALL_ID = "installation_id";
    private static final String CREDENTIAL = "alert_credential";
    private static final String CREDENTIAL_IV = "alert_credential_iv";
    private static final String SUPABASE_URL = "supabase_url";
    private static final String ANON_KEY = "supabase_anon_key";
    private static final String KEY_ALIAS = "ims_alert_credential_key";
    private static final String OFFLINE_QUEUE_KEY_ALIAS = "ims_offline_submission_key";
    private static final String DEVICE_SECRET = "device_proof_secret";
    private static final String DEVICE_SECRET_IV = "device_proof_secret_iv";
    private final Context context;
    private final WebView webView;

    public ImsNativeBridge(Context context) {
        this(context, null);
    }

    public ImsNativeBridge(Context context, WebView webView) {
        this.context = context.getApplicationContext();
        this.webView = webView;
    }

    @JavascriptInterface
    public void setZoomEnabled(boolean enabled) {
        if (webView == null) return;
        ((android.app.Activity) webView.getContext()).runOnUiThread(() -> {
            WebSettings settings = webView.getSettings();
            settings.setSupportZoom(enabled);
            settings.setBuiltInZoomControls(enabled);
            settings.setDisplayZoomControls(false);
        });
    }

    private SharedPreferences prefs() { return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE); }

    private String getInstallationIdValue() {
        String id = prefs().getString(INSTALL_ID, null);
        if (id == null || id.isEmpty()) {
            id = UUID.randomUUID().toString();
            prefs().edit().putString(INSTALL_ID, id).apply();
        }
        return id;
    }

    @JavascriptInterface
    public String getInstallationId() {
        try { return new JSONObject().put("installationId", getInstallationIdValue()).toString(); }
        catch (Exception e) { return "{\"error\":\"installation_id_unavailable\"}"; }
    }

    private byte[] getDeviceSecretBytes() throws Exception {
        String encrypted=prefs().getString(DEVICE_SECRET,null);
        String iv=prefs().getString(DEVICE_SECRET_IV,null);
        if(encrypted!=null&&iv!=null){
            Cipher decrypt=Cipher.getInstance("AES/GCM/NoPadding");
            decrypt.init(Cipher.DECRYPT_MODE,getOrCreateKey(),new GCMParameterSpec(128,Base64.decode(iv,Base64.NO_WRAP)));
            return decrypt.doFinal(Base64.decode(encrypted,Base64.NO_WRAP));
        }
        byte[] secret=new byte[32];
        new SecureRandom().nextBytes(secret);
        Cipher encrypt=Cipher.getInstance("AES/GCM/NoPadding");
        encrypt.init(Cipher.ENCRYPT_MODE,getOrCreateKey());
        byte[] cipherText=encrypt.doFinal(secret);
        prefs().edit().putString(DEVICE_SECRET,Base64.encodeToString(cipherText,Base64.NO_WRAP))
            .putString(DEVICE_SECRET_IV,Base64.encodeToString(encrypt.getIV(),Base64.NO_WRAP)).apply();
        return secret;
    }
    private static String hex(byte[] bytes){
        StringBuilder out=new StringBuilder(bytes.length*2);
        for(byte value:bytes)out.append(String.format(java.util.Locale.US,"%02x",value&0xff));
        return out.toString();
    }
    @JavascriptInterface
    public String registerDevice(String json) {
        java.net.HttpURLConnection connection = null;
        try {
            JSONObject input = new JSONObject(json);
            String baseUrl = input.getString("supabaseUrl");
            String anonKey = input.getString("anonKey");
            String accessToken = input.getString("accessToken");
            java.net.URL endpoint = new java.net.URL(baseUrl.replaceAll("/+$", "") + "/functions/v1/ims-device-management");
            if (!"https".equalsIgnoreCase(endpoint.getProtocol()) ||
                !"ezfgtfkdjcfhkblnmsxl.supabase.co".equalsIgnoreCase(endpoint.getHost())) {
                throw new IllegalArgumentException("Untrusted registration endpoint.");
            }
            String installationId = getInstallationIdValue();
            String timestamp = String.valueOf(System.currentTimeMillis());
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(getDeviceSecretBytes(), "HmacSHA256"));
            String signature = hex(mac.doFinal((installationId + ":" + timestamp).getBytes(java.nio.charset.StandardCharsets.UTF_8)));
            JSONObject body = new JSONObject();
            body.put("operation", "request_registration");
            body.put("installationId", installationId);
            body.put("installationType", "native_android");
            body.put("deviceSecretHex", hex(getDeviceSecretBytes()));
            body.put("manufacturer", input.optString("manufacturer", Build.MANUFACTURER));
            body.put("deviceModel", input.optString("deviceModel", Build.MODEL));
            body.put("osVersion", input.optString("osVersion", Build.VERSION.RELEASE));
            body.put("appVersion", input.optString("appVersion", ""));
            body.put("designation", input.optString("designation", "secondary"));
            connection = (java.net.HttpURLConnection) endpoint.openConnection();
            connection.setRequestMethod("POST");
            connection.setConnectTimeout(15000);
            connection.setReadTimeout(20000);
            connection.setDoOutput(true);
            connection.setRequestProperty("Content-Type", "application/json");
            connection.setRequestProperty("apikey", anonKey);
            connection.setRequestProperty("Authorization", "Bearer " + accessToken);
            connection.setRequestProperty("Origin", "https://appassets.androidplatform.net");
            connection.setRequestProperty("x-client-info", "self-monitoring-system; ims-device-proof=" + installationId + "." + timestamp + "." + signature);
            byte[] payload = body.toString().getBytes(java.nio.charset.StandardCharsets.UTF_8);
            try (java.io.OutputStream output = connection.getOutputStream()) { output.write(payload); }
            int status = connection.getResponseCode();
            java.io.InputStream stream = status >= 200 && status < 400 ? connection.getInputStream() : connection.getErrorStream();
            java.io.ByteArrayOutputStream responseBytes = new java.io.ByteArrayOutputStream();
            if (stream != null) {
                try (java.io.InputStream source = stream) {
                    byte[] buffer = new byte[4096];
                    int count;
                    while ((count = source.read(buffer)) != -1) responseBytes.write(buffer, 0, count);
                }
            }
            String response = responseBytes.toString("UTF-8");
            if (status < 200 || status >= 300) {
                try { return new JSONObject().put("error", new JSONObject(response).optString("error", "Device registration failed (" + status + ").")).toString(); }
                catch (Exception ignored) { return new JSONObject().put("error", "Device registration failed (" + status + ").").toString(); }
            }
            return response;
        } catch (Exception e) {
            try { return new JSONObject().put("error", e.getMessage() == null ? "Native device registration failed." : e.getMessage()).toString(); }
            catch (Exception ignored) { return "{\"error\":\"Native device registration failed.\"}"; }
        } finally {
            if (connection != null) connection.disconnect();
        }
    }

    @JavascriptInterface
    public String signDeviceRequest(){
        try{
            String installationId=getInstallationIdValue();
            String timestamp=String.valueOf(System.currentTimeMillis());
            Mac mac=Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(getDeviceSecretBytes(),"HmacSHA256"));
            String signature=hex(mac.doFinal((installationId+":"+timestamp).getBytes(java.nio.charset.StandardCharsets.UTF_8)));
            return new JSONObject().put("installationId",installationId).put("timestamp",timestamp).put("signature",signature).toString();
        }catch(Exception e){return "{}";}
    }

    private SecretKey getOrCreateKey() throws Exception {
        KeyStore keyStore = KeyStore.getInstance("AndroidKeyStore");
        keyStore.load(null);
        if (keyStore.containsAlias(KEY_ALIAS)) return ((KeyStore.SecretKeyEntry) keyStore.getEntry(KEY_ALIAS, null)).getSecretKey();
        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        generator.init(new KeyGenParameterSpec.Builder(KEY_ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setRandomizedEncryptionRequired(true)
            .build());
        return generator.generateKey();
    }

    private SecretKey getOrCreateOfflineQueueKey() throws Exception {
        KeyStore keyStore = KeyStore.getInstance("AndroidKeyStore");
        keyStore.load(null);
        if (keyStore.containsAlias(OFFLINE_QUEUE_KEY_ALIAS)) {
            return ((KeyStore.SecretKeyEntry) keyStore.getEntry(OFFLINE_QUEUE_KEY_ALIAS, null)).getSecretKey();
        }
        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        generator.init(new KeyGenParameterSpec.Builder(OFFLINE_QUEUE_KEY_ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setRandomizedEncryptionRequired(true)
            .build());
        return generator.generateKey();
    }

    @JavascriptInterface
    public String storeAlertCredential(String json) {
        try {
            JSONObject input = new JSONObject(json);
            String credential = input.getString("credential");
            String url = input.getString("supabaseUrl");
            String anonKey = input.getString("anonKey");
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE, getOrCreateKey());
            byte[] encrypted = cipher.doFinal(credential.getBytes(java.nio.charset.StandardCharsets.UTF_8));
            prefs().edit()
                .putString(CREDENTIAL, Base64.encodeToString(encrypted, Base64.NO_WRAP))
                .putString(CREDENTIAL_IV, Base64.encodeToString(cipher.getIV(), Base64.NO_WRAP))
                .putString(SUPABASE_URL, url)
                .putString(ANON_KEY, anonKey)
                .putString("alert_credential_expires_at", input.optString("expiresAt", ""))
                .apply();
            return "{\"stored\":true}";
        } catch (Exception e) { return "{\"stored\":false,\"error\":\"secure_storage_failed\"}"; }
    }

    static String readCredential(Context context) {
        try {
            SharedPreferences prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
            String encrypted = prefs.getString(CREDENTIAL, null);
            String iv = prefs.getString(CREDENTIAL_IV, null);
            if (encrypted == null || iv == null) return null;
            KeyStore keyStore = KeyStore.getInstance("AndroidKeyStore");
            keyStore.load(null);
            SecretKey key = ((KeyStore.SecretKeyEntry) keyStore.getEntry(KEY_ALIAS, null)).getSecretKey();
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, key, new GCMParameterSpec(128, Base64.decode(iv, Base64.NO_WRAP)));
            return new String(cipher.doFinal(Base64.decode(encrypted, Base64.NO_WRAP)), java.nio.charset.StandardCharsets.UTF_8);
        } catch (Exception e) { return null; }
    }

    @JavascriptInterface
    public String markImsSubmittedOffline(String json) {
        try {
            JSONObject input = new JSONObject(json);
            String reportDate = input.optString("reportDate", "");
            String soUnitId = input.optString("soUnitId", "");
            String idempotencyKey = input.optString("idempotencyKey", "");
            JSONObject submission = input.optJSONObject("submission");
            if (!reportDate.matches("\\d{4}-\\d{2}-\\d{2}") || soUnitId.isEmpty()
                    || idempotencyKey.isEmpty() || submission == null) {
                return new JSONObject().put("persisted", false).put("error", "invalid_offline_submission").toString();
            }
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE, getOrCreateOfflineQueueKey());
            byte[] encrypted = cipher.doFinal(submission.toString().getBytes(java.nio.charset.StandardCharsets.UTF_8));
            org.json.JSONArray current = new org.json.JSONArray(prefs().getString("offline_ims_submissions", "[]"));
            org.json.JSONArray next = new org.json.JSONArray();
            for (int i = 0; i < current.length(); i++) {
                JSONObject item = current.optJSONObject(i);
                if (item == null) continue;
                boolean sameSubmission = reportDate.equals(item.optString("reportDate"))
                    && soUnitId.equals(item.optString("soUnitId"));
                if (sameSubmission) {
                    // A retry is idempotent only when both its key and complete
                    // decrypted payload match. Never bless a changed payload under
                    // an old key, and never overwrite the original queued report.
                    if (idempotencyKey.equals(item.optString("idempotencyKey"))) {
                        String existingCiphertext = item.optString("ciphertext", "");
                        String existingIv = item.optString("iv", "");
                        if (existingCiphertext.isEmpty() || existingIv.isEmpty()) {
                            return new JSONObject().put("persisted", false)
                                .put("error", "offline_submission_payload_unreadable").toString();
                        }
                        Cipher existingCipher = Cipher.getInstance("AES/GCM/NoPadding");
                        existingCipher.init(Cipher.DECRYPT_MODE, getOrCreateOfflineQueueKey(),
                            new GCMParameterSpec(128, Base64.decode(existingIv, Base64.NO_WRAP)));
                        byte[] existingPlain = existingCipher.doFinal(
                            Base64.decode(existingCiphertext, Base64.NO_WRAP));
                        JSONObject existingSubmission = new JSONObject(new String(
                            existingPlain, java.nio.charset.StandardCharsets.UTF_8));
                        if (canonicalJson(existingSubmission).equals(canonicalJson(submission))) {
                            return new JSONObject().put("persisted", true)
                                .put("alreadyQueued", true).toString();
                        }
                        return new JSONObject().put("persisted", false)
                            .put("error", "offline_submission_payload_conflict").toString();
                    }
                    return new JSONObject().put("persisted", false)
                        .put("error", "offline_submission_conflict").toString();
                }
                next.put(item);
            }
            next.put(new JSONObject().put("reportDate", reportDate).put("soUnitId", soUnitId)
                .put("idempotencyKey", idempotencyKey).put("savedAt", System.currentTimeMillis())
                .put("ciphertext", Base64.encodeToString(encrypted, Base64.NO_WRAP))
                .put("iv", Base64.encodeToString(cipher.getIV(), Base64.NO_WRAP)));
            boolean saved = prefs().edit().putString("offline_ims_submissions", next.toString()).commit();
            return new JSONObject().put("persisted", saved).put("alreadyQueued", false).toString();
        } catch (Exception e) {
            try { return new JSONObject().put("persisted", false).put("error", "offline_submission_storage_failed").toString(); }
            catch (Exception ignored) { return "{}"; }
        }
    }

    @JavascriptInterface
    public String getOfflineSubmissions() {
        try {
            org.json.JSONArray stored = new org.json.JSONArray(prefs().getString("offline_ims_submissions", "[]"));
            org.json.JSONArray submissions = new org.json.JSONArray();
            for (int i = 0; i < stored.length(); i++) {
                JSONObject item = stored.optJSONObject(i);
                if (item == null) continue;
                String ciphertext = item.optString("ciphertext", "");
                String iv = item.optString("iv", "");
                if (ciphertext.isEmpty() || iv.isEmpty()) continue;
                Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
                cipher.init(Cipher.DECRYPT_MODE, getOrCreateOfflineQueueKey(),
                    new GCMParameterSpec(128, Base64.decode(iv, Base64.NO_WRAP)));
                byte[] plain = cipher.doFinal(Base64.decode(ciphertext, Base64.NO_WRAP));
                JSONObject payload = new JSONObject(new String(plain, java.nio.charset.StandardCharsets.UTF_8));
                // Carry the stable queue key alongside the decrypted payload so the
                // sync acknowledgement can clear only this exact queued submission.
                payload.put("reportDate", item.optString("reportDate", ""));
                payload.put("soUnitId", item.optString("soUnitId", ""));
                payload.put("idempotencyKey", item.optString("idempotencyKey", ""));
                submissions.put(payload);
            }
            return new JSONObject().put("submissions", submissions).toString();
        } catch (Exception e) {
            try { return new JSONObject().put("submissions", new org.json.JSONArray()).put("error", "offline_queue_decryption_failed").toString(); }
            catch (Exception ignored) { return "{}"; }
        }
    }

    @JavascriptInterface
    public String confirmImsSubmissionSynced(String json) {
        try {
            JSONObject input = new JSONObject(json);
            String reportDate = input.optString("reportDate", "");
            String soUnitId = input.optString("soUnitId", "");
            String idempotencyKey = input.optString("idempotencyKey", "");
            if (!reportDate.matches("\\d{4}-\\d{2}-\\d{2}") || soUnitId.isEmpty() || idempotencyKey.isEmpty()) {
                return new JSONObject().put("cleared", false).put("error", "invalid_sync_acknowledgement").toString();
            }
            org.json.JSONArray current = new org.json.JSONArray(prefs().getString("offline_ims_submissions", "[]"));
            org.json.JSONArray next = new org.json.JSONArray();
            boolean matched = false;
            for (int i = 0; i < current.length(); i++) {
                JSONObject item = current.optJSONObject(i);
                if (item == null) continue;
                boolean exactSubmission = reportDate.equals(item.optString("reportDate"))
                    && soUnitId.equals(item.optString("soUnitId"))
                    && idempotencyKey.equals(item.optString("idempotencyKey"));
                if (exactSubmission) matched = true;
                else next.put(item);
            }
            if (!matched) return new JSONObject().put("cleared", false).put("error", "queued_submission_not_found").toString();
            boolean saved = prefs().edit().putString("offline_ims_submissions", next.toString()).commit();
            return new JSONObject().put("cleared", saved).put("matched", matched).toString();
        } catch (Exception e) {
            try { return new JSONObject().put("cleared", false).toString(); }
            catch (Exception ignored) { return "{}"; }
        }
    }

    @JavascriptInterface
    public String rollbackImsSubmittedOffline(String json) {
        try {
            JSONObject input = new JSONObject(json);
            String reportDate = input.optString("reportDate", "");
            String soUnitId = input.optString("soUnitId", "");
            String idempotencyKey = input.optString("idempotencyKey", "");
            if (!reportDate.matches("\\d{4}-\\d{2}-\\d{2}") || soUnitId.isEmpty() || idempotencyKey.isEmpty()) {
                return new JSONObject().put("cleared", false).put("error", "invalid_rollback_identity").toString();
            }
            org.json.JSONArray current = new org.json.JSONArray(prefs().getString("offline_ims_submissions", "[]"));
            org.json.JSONArray next = new org.json.JSONArray();
            boolean matched = false;
            for (int i = 0; i < current.length(); i++) {
                JSONObject item = current.optJSONObject(i);
                if (item == null) continue;
                boolean exactSubmission = reportDate.equals(item.optString("reportDate", ""))
                    && soUnitId.equals(item.optString("soUnitId", ""))
                    && idempotencyKey.equals(item.optString("idempotencyKey", ""));
                if (exactSubmission) matched = true;
                else next.put(item);
            }
            if (!matched) return new JSONObject().put("cleared", false).put("error", "queued_submission_not_found").toString();
            boolean saved = prefs().edit().putString("offline_ims_submissions", next.toString()).commit();
            return new JSONObject().put("cleared", saved).put("matched", matched).toString();
        } catch (Exception e) {
            try { return new JSONObject().put("cleared", false).put("error", "offline_queue_rollback_failed").toString(); }
            catch (Exception ignored) { return "{}"; }
        }
    }

    @JavascriptInterface
    public String testVoiceAlert() {
        try {
            Intent intent = new Intent(context, ImsAlertService.class);
            intent.putExtra("ims_test_voice_alert", true);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) context.startForegroundService(intent);
            else context.startService(intent);
            return new JSONObject().put("started", true).toString();
        } catch (Exception e) {
            try { return new JSONObject().put("started", false).put("error", "test_alert_start_failed").toString(); }
            catch (Exception ignored) { return "{}"; }
        }
    }

    @JavascriptInterface
    public String setVoicePreferences(String json) {
        try {
            JSONObject input = new JSONObject(json);
            String language = input.optString("language", "both");
            String gender = input.optString("gender", "system");
            if (!java.util.Arrays.asList("english","bangla","both").contains(language)
                    || !java.util.Arrays.asList("system","male","female").contains(gender)) {
                return new JSONObject().put("saved", false).put("error", "invalid_voice_preferences").toString();
            }
            boolean saved = prefs().edit().putString("voice_language", language)
                .putString("voice_gender", gender).commit();
            return new JSONObject().put("saved", saved).put("language", language).put("gender", gender).toString();
        } catch (Exception e) {
            try { return new JSONObject().put("saved", false).toString(); }
            catch (Exception ignored) { return "{}"; }
        }
    }

    @JavascriptInterface
    public String schedulePoll(String json) {
        try {
            JSONObject input = new JSONObject(json);
            int minutes = Math.max(1, Math.min(1440, input.optInt("intervalMinutes", 10)));
            prefs().edit().putInt("poll_interval_minutes", minutes).putBoolean("poll_enabled", true).apply();
            ImsAlertReceiver.schedule(context, minutes);
            return "{\"scheduled\":true,\"intervalMinutes\":" + minutes + "}";
        } catch (Exception e) { return "{\"scheduled\":false,\"error\":\"schedule_failed\"}"; }
    }

    @JavascriptInterface
    public String cancelPoll() {
        prefs().edit().putBoolean("poll_enabled", false).apply();
        ImsAlertReceiver.cancel(context);
        return "{\"cancelled\":true}";
    }

    @JavascriptInterface
    public String requestExactAlarmPermission() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            AlarmManager alarm = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
            if (alarm != null && !alarm.canScheduleExactAlarms()) {
                Intent intent = new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM);
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                context.startActivity(intent);
                return "{\"permission\":\"requested\"}";
            }
        }
        return "{\"permission\":\"allowed\"}";
    }

    @JavascriptInterface
    public String openNotificationSettings() {
        try {
            Intent intent;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                intent = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS);
                intent.putExtra(Settings.EXTRA_APP_PACKAGE, context.getPackageName());
            } else {
                intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
                intent.setData(Uri.parse("package:" + context.getPackageName()));
            }
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            context.startActivity(intent);
            return "{\"opened\":true}";
        } catch (Exception e) {
            return "{\"opened\":false,\"error\":\"notification_settings_unavailable\"}";
        }
    }

    @JavascriptInterface
    public String openBatteryOptimizationSettings() {
        try {
            Intent intent = new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            context.startActivity(intent);
            return "{\"opened\":true}";
        } catch (Exception e) {
            return "{\"opened\":false,\"error\":\"battery_settings_unavailable\"}";
        }
    }

    @JavascriptInterface
    public String openTtsSettings() {
        try {
            Intent intent = new Intent("com.android.settings.TTS_SETTINGS");
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            context.startActivity(intent);
            return "{\"opened\":true}";
        } catch (Exception e) {
            return "{\"opened\":false,\"error\":\"tts_settings_unavailable\"}";
        }
    }

    @JavascriptInterface
    public String getDeviceInfo() {
        try {
            JSONObject result = new JSONObject();
            result.put("installationId", getInstallationIdValue());
            result.put("manufacturer", Build.MANUFACTURER == null ? "" : Build.MANUFACTURER);
            result.put("deviceModel", Build.MODEL == null ? "" : Build.MODEL);
            result.put("osVersion", Build.VERSION.RELEASE == null ? "" : Build.VERSION.RELEASE);
            result.put("appVersion", context.getPackageManager().getPackageInfo(context.getPackageName(), 0).versionName);
            BatteryManager battery = (BatteryManager) context.getSystemService(Context.BATTERY_SERVICE);
            int batteryPercent = battery == null ? -1 : battery.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY);
            result.put("batteryPercent", batteryPercent < 0 || batteryPercent > 100 ? JSONObject.NULL : batteryPercent);
            result.put("isCharging", isCharging());
            result.put("networkType", networkType());
            result.put("networkConnected", isNetworkConnected());
            result.put("internetReachable", isInternetReachable());
            result.put("notificationPermission", Build.VERSION.SDK_INT < 33 || context.checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) == android.content.pm.PackageManager.PERMISSION_GRANTED);
            AlarmManager alarm = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
            result.put("exactAlarmAllowed", Build.VERSION.SDK_INT < Build.VERSION_CODES.S || (alarm != null && alarm.canScheduleExactAlarms()));
            PowerManager power = (PowerManager) context.getSystemService(Context.POWER_SERVICE);
            result.put("backgroundRestricted", power != null && !power.isIgnoringBatteryOptimizations(context.getPackageName()));
            Intent ttsCheck = new Intent(TextToSpeech.Engine.ACTION_CHECK_TTS_DATA);
            result.put("ttsAvailable", context.getPackageManager().resolveActivity(ttsCheck, 0) != null);
            SharedPreferences alertPrefs = context.getSharedPreferences("ims_native_secure", Context.MODE_PRIVATE);
            result.put("reminderServiceAvailable", alertPrefs.getBoolean("poll_enabled", false)
                && readCredential(context) != null);
            result.put("offlineSubmittedReportDates", getOfflineSubmittedReportDates());
            result.put("voiceLanguage", alertPrefs.getString("voice_language", "both"));
            result.put("voiceGender", alertPrefs.getString("voice_gender", "system"));
            result.put("lastVoiceTestAt", alertPrefs.getString("last_voice_test_at", ""));
            return result.toString();
        } catch (Exception e) { return "{\"error\":\"device_info_unavailable\"}"; }
    }

    private org.json.JSONArray getOfflineSubmittedReportDates() {
        org.json.JSONArray dates = new org.json.JSONArray();
        try {
            org.json.JSONArray entries = new org.json.JSONArray(prefs().getString("offline_ims_submissions", "[]"));
            java.util.HashSet<String> seen = new java.util.HashSet<>();
            for (int i = 0; i < entries.length(); i++) {
                JSONObject item = entries.optJSONObject(i);
                String date = item == null ? "" : item.optString("reportDate", "");
                String soUnitId = item == null ? "" : item.optString("soUnitId", "");
                String key = date + ":" + soUnitId;
                if (!date.isEmpty() && !soUnitId.isEmpty() && seen.add(key)) {
                    dates.put(new JSONObject().put("reportDate", date).put("soUnitId", soUnitId));
                }
            }
        } catch (Exception ignored) { }
        return dates;
    }

    private boolean isCharging() {
        android.content.Intent battery = context.registerReceiver(null, new android.content.IntentFilter(Intent.ACTION_BATTERY_CHANGED));
        if (battery == null) return false;
        int status = battery.getIntExtra(BatteryManager.EXTRA_STATUS, -1);
        return status == BatteryManager.BATTERY_STATUS_CHARGING || status == BatteryManager.BATTERY_STATUS_FULL;
    }
    private boolean isNetworkConnected() {
        ConnectivityManager cm = (ConnectivityManager) context.getSystemService(Context.CONNECTIVITY_SERVICE);
        Network network = cm == null ? null : cm.getActiveNetwork();
        NetworkCapabilities caps = network == null ? null : cm.getNetworkCapabilities(network);
        return caps != null && caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET);
    }
    private boolean isInternetReachable() {
        ConnectivityManager cm = (ConnectivityManager) context.getSystemService(Context.CONNECTIVITY_SERVICE);
        Network network = cm == null ? null : cm.getActiveNetwork();
        NetworkCapabilities caps = network == null ? null : cm.getNetworkCapabilities(network);
        return caps != null && caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED);
    }
    private String networkType() {
        ConnectivityManager cm = (ConnectivityManager) context.getSystemService(Context.CONNECTIVITY_SERVICE);
        Network network = cm == null ? null : cm.getActiveNetwork();
        NetworkCapabilities caps = network == null ? null : cm.getNetworkCapabilities(network);
        if (caps == null) return "offline";
        if (caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)) return "wifi";
        if (caps.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR)) return "cellular";
        if (caps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET)) return "ethernet";
        return "other";
    }
}
