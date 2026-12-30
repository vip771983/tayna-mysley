# Parallel-package APK — build, signing and safe migration

Status: build implementation added; CI verification and Android device test are pending.

## Package separation

- Existing app: \`com.myslei.diary\`
- New parallel app: \`com.myslei.diary.parallel\`
- New app uses a different Android application ID and therefore a separate Android private-data sandbox.
- The original app's APK, signing identity, app data, settings and installation are not changed by the build.
- The new manifest's FileProvider authority is rewritten from \`com.myslei.diary.share\` to \`com.myslei.diary.parallel.share\`.
- Native Java class namespace remains \`com.myslei.diary\`; this is not the Android application ID and does not cause the two app sandboxes to merge.

The builder patches the binary Android manifest string pool without rebuilding Android resources. It fails closed if the source manifest layout differs from the audited format, if the provider authority is not updated, or if the old dotted package ID remains in the manifest or DEX.

## Build artifact

GitHub Actions workflow: \`.github/workflows/build-parallel-package-screenshot-apk.yml\`

Artifact name: \`veda-diary-parallel-package-screenshot-toggle-unsigned\`

The artifact is unsigned and cannot be installed until signed with a new owner-controlled key. CI verifies the package ID, provider authority, native screenshot bridge, DEX flags, APK ZIP integrity and that the artifact is unsigned.

## Create and retain a new signing key

Perform this on a trusted computer with Android build-tools installed. Keep the keystore and its passwords in a secure password manager and a separate encrypted backup. Never commit or upload the keystore to this repository or send it in chat.

Generate a key once; do not generate a new key for every release:

\`\`\`bash
keytool -genkeypair -v \\
  -keystore /secure/path/veda-diary-parallel-release.jks \\
  -alias veda-diary-parallel \\
  -keyalg RSA -keysize 3072 -validity 10000
\`\`\`

\`keytool\` interactively asks for the keystore password and certificate details. Retain the exact keystore file, alias and password. Losing this new key will block future in-place updates of the parallel app.

Read the certificate SHA-256 fingerprint:

\`\`\`bash
keytool -list -v \\
  -keystore /secure/path/veda-diary-parallel-release.jks \\
  -alias veda-diary-parallel
\`\`\`

Use the \`SHA256\` fingerprint from this output for the read-only preflight below.

## Align, sign and verify

After downloading the unsigned APK artifact from the workflow run:

\`\`\`bash
zipalign -p -f 4 unsigned-parallel-screenshot-toggle.apk aligned-parallel.apk

read -rsp 'Keystore password: ' KS_PASS; echo
read -rsp 'Key password: ' KEY_PASS; echo
export KS_PASS KEY_PASS

apksigner sign \\
  --ks /secure/path/veda-diary-parallel-release.jks \\
  --ks-key-alias veda-diary-parallel \\
  --ks-pass env:KS_PASS --key-pass env:KEY_PASS \\
  --out veda-diary-parallel-signed.apk aligned-parallel.apk

unset KS_PASS KEY_PASS

apksigner verify --verbose --print-certs veda-diary-parallel-signed.apk
zipalign -c -v 4 veda-diary-parallel-signed.apk
\`\`\`

If the key password equals the store password, enter the same value at both prompts. Do not put passwords directly in shell command arguments or shell history.

## Read-only device preflight

With the original app still installed and USB debugging authorized, run:

\`\`\`bash
bash tools/preflight_parallel_package_install.sh \\
  /path/to/veda-diary-parallel-signed.apk \\
  SHA256_FINGERPRINT_FROM_KEYTOOL
\`\`\`

The script verifies:
- the original \`com.myslei.diary\` package is still installed;
- candidate package is exactly \`com.myslei.diary.parallel\`;
- candidate signer matches the fingerprint from the retained new key;
- APK signature and ZIP alignment are valid;
- if the parallel package already exists, its signer matches the candidate.

The script is read-only. It does not install, uninstall, clear data, or alter either app.

## Installation and data transfer — separate approval required

The owner has approved preparation of the parallel build, not installation or data migration. Do not install automatically.

Before any installation:
1. Export a fresh backup from the original app.
2. Copy the file off the phone to a second independent location.
3. Validate JSON structure, schema version, record count, and media payloads. Do not share private diary text.
4. If encrypted, confirm the owner knows the PIN or recovery answer; never request it in chat.
5. Confirm the signed candidate passes read-only device preflight.
6. Ask for explicit approval to install the new package.

Only after separate approval may the new package be installed as a first install. Do not run \`adb uninstall\`, \`pm clear\`, or any command against the original package.

After installation, import the backup into the empty parallel app using the in-app restore flow. Prefer \`Дополнить\` on the empty new app. Verify record count, representative text, photos, voice and drawing blocks, then force-stop/reopen and verify persistence.

The backup format uses the app marker \`veda-diary\` and is accepted by the current v1 importer. This indicates format compatibility, not yet proven Android-device migration. PIN/recovery decryption and media restoration must be tested with a disposable copy before relying on the migrated app.

Android SharedPreferences, biometric enrollment, notification schedules, app permissions and other native-only state are not part of the diary JSON backup and may need manual setup in the parallel app.

## Stop conditions

Stop without installing if CI package/manifest/DEX verification fails, the candidate signer does not match the retained key, original package is absent, backup cannot be validated, encrypted backup cannot be decrypted, or media payloads are missing. Keep the original app installed and untouched until the owner has independently confirmed the new copy.
