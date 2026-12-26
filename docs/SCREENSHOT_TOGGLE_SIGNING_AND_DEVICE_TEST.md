# Screenshot toggle — safe signing and Android 10 verification

Status: native DEX and browser checks passed; device runtime test is pending. This procedure is deliberately split into a read-only preflight and a separately approved installation. Do not uninstall the existing app or clear its data.

## Known-good build input and signing identity

The native build is based on `release/Tayna-mysley-0.95-server-fix2.apk`. Its signing certificate SHA-256 fingerprint is:

```
DA:98:1C:E7:95:34:8F:22:25:DF:A0:A4:12:F8:DC:24:3B:21:80:44:EB:01:9A:DF:0E:A5:6B:BA:44:2D:85:CB
```

The native toggle APK is intentionally unsigned. The public certificate inside an APK cannot recreate the private key. A new key, Android debug key, or temporary CI key is not a substitute: Android will reject an update signed by a different key.

## Safe signing

Use the original keystore that produced the fingerprint above. Do not upload the keystore or disclose passwords in chat, commit them to Git, or print them in CI logs.

On a trusted local machine with Android build-tools installed:

1. Keep the unsigned build artifact unchanged as the source.
2. Align a copy:
   ```bash
   zipalign -p -f 4 unsigned-screenshot-toggle.apk aligned-screenshot-toggle.apk
   ```
3. Sign using the original keystore. Enter secrets through environment variables or a protected prompt; never put passwords literally in shell history:
   ```bash
   read -rsp 'Keystore password: ' KS_PASS; echo
   read -rsp 'Key password: ' KEY_PASS; echo
   export KS_PASS KEY_PASS
   apksigner sign --ks /secure/path/original-release.jks --ks-key-alias YOUR_ALIAS \
     --ks-pass env:KS_PASS --key-pass env:KEY_PASS \
     --out veda-diary-screenshot-toggle-signed.apk aligned-screenshot-toggle.apk
   unset KS_PASS KEY_PASS
   ```
   If the key password equals the store password, the same protected value may be used for both. If the keystore is PKCS12, use the same keystore path and alias with the corresponding password.
4. Verify the signature and fingerprint:
   ```bash
   apksigner verify --verbose --print-certs veda-diary-screenshot-toggle-signed.apk
   ```
   The signer SHA-256 must exactly match the fingerprint above.

Do not continue if the fingerprint differs or if the original keystore is unavailable.

## Read-only device preflight

Connect the Android 10 phone with USB debugging enabled and authorize the computer. This check only reads the installed base APK and the candidate; it does not install or alter app data.

Run from the repository root after signing:

```bash
bash tools/preflight_screenshot_toggle_update.sh /path/to/veda-diary-screenshot-toggle-signed.apk
```

The script verifies the installed package ID, candidate package ID, both signer fingerprints, APK signature, and ZIP alignment. It exits with STOP on any mismatch. It never runs `adb install`, `pm clear`, or uninstall.

## Android 10 runtime test — only after preflight and explicit approval

Before any update, export a fresh in-app backup and copy it off the phone. Confirm that the exported JSON is non-empty and parseable; retain the current installed APK and the backup separately. This is a precaution, not a substitute for matching signatures.

After a successful read-only preflight and explicit approval to update, install as an update only:

```bash
adb install -r veda-diary-screenshot-toggle-signed.apk
```

Never use `adb uninstall`, `pm clear`, app-data deletion, or a factory reset as a workaround for a signature mismatch. If `adb install -r` reports `INSTALL_FAILED_UPDATE_INCOMPATIBLE`, stop; do not uninstall.

Test on device and record each result:

- [ ] Existing diary entries, attachments, settings, and account mode are still present immediately after update.
- [ ] Fresh install preference state is not assumed: on an existing install with no `allow_screenshots` key, behavior remains deny (FLAG_SECURE on).
- [ ] With switch OFF, Android blocks screenshots and screen recording.
- [ ] Turn switch ON: screenshot succeeds without restarting the app.
- [ ] Turn switch OFF again: screenshot and screen recording are blocked immediately.
- [ ] Force-stop/reopen the app: selected switch state persists.
- [ ] Recent Apps preview follows the selected policy.
- [ ] Create/edit/save/open diary entries; verify no content loss.
- [ ] Export backup, validate JSON, then import only into a separate test copy/profile if available. Do not use restore as a test against the only live data set.
- [ ] Check file chooser / JSON import still opens after the preserved native file-chooser patch.

Record Android version/build, device model, APK SHA-256, signer fingerprint, and each pass/fail. A CI pass is not a substitute for this device test.

## Current status and stop conditions

- DEX build and static audit: passed in GitHub Actions.
- Browser preview smoke test: passed.
- Native Android runtime behavior: not yet tested on the phone.
- Signing key: not present in the repository; availability must be confirmed by the owner.
- No install or data migration has been performed by this procedure.

Stop if the original keystore is missing, either signer fingerprint differs, package ID differs, APK signature/alignment fails, or the backup cannot be validated.


## Confirmed original signing key on the OpenClaw host — 2026-12-26

The owner has confirmed that the original server-fix2 signing key is available on the OpenClaw host:

- Keystore: `/root/.openclaw/secrets/tayna-mysley-release.jks`
- Alias: `tayna`
- Password file: `/root/.openclaw/secrets/tayna-mysley-release.pass`
- Both files are expected to have mode `600`.
- Certificate identity: CN=Tayna Mysley Dev, OU=Dev, O=Myslei, L=Moscow, C=RU.
- Expected SHA-256: `DA981CE795348F2225DFA0A412F8DC243B218044EB019ADF0EA56BBA442D85CB`.

The owner has verified that this certificate matches `release/Tayna-mysley-0.95-server-fix2.apk`. The older base `Tayna-mysley-0.95.apk` is signed by a different Veda Diary Dev certificate and is not the signing source for this in-place update.

A guarded signing helper has been added at `tools/sign_screenshot_toggle_with_serverfix2_key.sh`. On the OpenClaw host, after downloading the unsigned artifact from workflow run `51841017124`, run:

```bash
bash tools/sign_screenshot_toggle_with_serverfix2_key.sh \
  /path/to/unsigned-screenshot-toggle.apk \
  /path/to/veda-diary-screenshot-toggle-signed.apk
```

The helper checks the package ID, keystore/password-file permissions, aligns the APK, signs with alias `tayna`, verifies the signature against the expected SHA-256, verifies alignment, and prints the final APK SHA-256. It does not install the APK or alter the phone. It does not read or print the password. Keep the keystore and password file on the OpenClaw host; do not copy them into the repository, GitHub Actions artifacts, or chat.

After signing, run the read-only device preflight from a machine with the phone connected:

```bash
bash tools/preflight_screenshot_toggle_update.sh /path/to/veda-diary-screenshot-toggle-signed.apk
```

Only if that check reports `PREFLIGHT PASS`, take a fresh validated in-app backup and obtain explicit approval before running an update install. Never uninstall or clear app data as a workaround. Device runtime checks remain pending.
