# Android APK update signing

## Why this is required

Android accepts an in-place APK update only when the package/application ID and signing certificate match the installed app, and the new version code is greater. The configured CI debug package ID is `com.tkfood.selfmonitoring.debug`.

GitHub-hosted runners are temporary. The default Android debug keystore created on each runner is not persistent, so APKs built by separate runs can have different signing certificates. Never distribute CI APKs as update-compatible until the persistent signing key is configured.

## Identify the APK already installed on the phone first

Do not uninstall or clear app data. Enable Android Developer Options and USB debugging, connect the phone to a trusted computer with Android Platform Tools installed, approve the USB debugging prompt, then run:

```bash
adb devices
adb shell pm list packages | grep -i selfmonitoring
adb shell pm path com.tkfood.selfmonitoring.debug
```

If the package path command returns a path such as `package:/data/app/.../base.apk`, pull the installed base APK without changing the phone:

```bash
adb pull /data/app/<returned-folder>/base.apk installed-self-monitoring.apk
```

Use the exact path returned by `adb shell pm path`. If it returns multiple split APK paths, pull the base APK; the signing certificate is shared across the package splits. On Windows Command Prompt, replace `grep` with `findstr /i`.

On the trusted computer, inspect the installed APK certificate and package metadata:

```bash
apksigner verify --verbose --print-certs installed-self-monitoring.apk
apkanalyzer manifest application-id installed-self-monitoring.apk
apkanalyzer manifest version-code installed-self-monitoring.apk
```

Compare the installed APK's signer SHA-256 certificate fingerprint and application ID with the candidate update APK. Do not attempt an update until both match and the candidate version code is higher. This check is necessary because the currently installed APK's origin has not yet been confirmed from the repository artifacts.

## Create the persistent signing key once

Run this on a trusted computer with Java's `keytool`. Keep the generated JKS file and passwords in a secure password manager. Do not commit the JKS file to Git.

```bash
keytool -genkeypair -v \
  -keystore ims-persistent-upload.jks \
  -alias ims-upload \
  -keyalg RSA -keysize 2048 -validity 10000
```

Choose and securely retain the keystore password, key password, and alias (`ims-upload`). Do not regenerate this key for future updates. Loss of the private key prevents signing future in-place updates.

## Add GitHub Actions secrets

In the repository, open **Settings → Secrets and variables → Actions → New repository secret** and add:

- `IMS_ANDROID_KEYSTORE_BASE64`: Base64 encoding of the complete JKS file.
  - Linux: `base64 -w 0 ims-persistent-upload.jks`
  - macOS: `base64 < ims-persistent-upload.jks | tr -d '\\n'`
  - Windows PowerShell: `[Convert]::ToBase64String([IO.File]::ReadAllBytes("ims-persistent-upload.jks"))`
- `IMS_ANDROID_KEYSTORE_PASSWORD`: keystore password.
- `IMS_ANDROID_KEY_ALIAS`: `ims-upload` (or the alias chosen when generating the key).
- `IMS_ANDROID_KEY_PASSWORD`: private-key password.

The workflow intentionally fails before packaging if any signing secret is absent. It decodes the JKS only into the temporary GitHub runner directory and does not upload the key as an artifact.

## Update rules

- Keep application ID `com.tkfood.selfmonitoring.debug` unchanged for the existing CI debug installation.
- CI version code is derived from the monotonically increasing GitHub Actions run number.
- Keep the same persistent signing key forever for this application ID.
- Do not uninstall the app merely to apply an update; first verify the signing certificate and version code.
- Keep Android app data and the native Keystore-backed device secret intact during normal in-place updates.
- A change to application ID or signing key is a migration, not an ordinary update. It can require reinstalling and registering the phone again.

## Current installation compatibility warning

The previously archived CI APK (artifact 17891573852) and the latest pre-persistent-key CI APK (artifact 17894030840) were inspected. Both use the same debug application ID configuration, but their signing certificate SHA-256 fingerprints differ:

- Previous artifact: `A9:ED:44:14:E2:85:EF:9D:16:F9:8B:18:0D:B8:7B:0F:C3:05:EC:C2:FF:C0:B8:B7:52:40:D1:E0:78:2C:72:61`
- Later artifact: `0E:07:6C:8D:9D:DE:2C:8A:7B:E1:0D:1B:91:26:C8:71:6B:2D:79:7A:87:0F:6A:3A:22:15:4E:2C:C5:39:D7:4E`

Therefore those two archived APKs are not mutually update-compatible. The original private key for the earlier ephemeral runner certificate is not present in the repository or either APK; a certificate does not contain the private key. The APK actually installed on the phone must be inspected using the steps above before deciding whether the persistent signing key can update it directly or whether a planned migration is needed.

## Build verification

The CI workflow runs the web test suite, builds the web assets, signs the APK with the persistent key, verifies the APK signature using Android's `apksigner`, and checks the package ID. Physical installation/update testing on the target Android phone is still required.
