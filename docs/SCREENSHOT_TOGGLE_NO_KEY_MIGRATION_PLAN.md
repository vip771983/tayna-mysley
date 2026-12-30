# Screenshot toggle delivery without the original signing key

Status: planning only. No package ID changes, signing, installation, uninstall, or data migration has been performed.

## Why an in-place update is blocked

The currently installed `com.myslei.diary` APK is signed with certificate SHA-256:

`DA:98:1C:E7:95:34:8F:22:25:DF:A0:A4:12:F8:DC:24:3B:21:80:44:EB:01:9A:DF:0E:A5:6B:BA:44:2D:85:CB`

The screenshot-toggle candidate is derived from that APK but the build artifact is unsigned. The public certificate embedded in the installed APK does not contain the private signing key. A newly generated key cannot sign an update to the existing package. Do not uninstall the installed app or clear its data to bypass this restriction.

## Viable route if the old key cannot be recovered

Build a *separate migration/test application* with a new application ID (package name), signed with a newly generated key controlled by the owner. It must coexist with the installed app and must not overwrite it. The user can then export a backup from the original app, copy the file off-device, validate it, and import it into the separate app.

This is not yet implemented. Before producing such an APK, audit every package-name dependency in:
- AndroidManifest.xml and manifest placeholders;
- smali class/package references and native bridge;
- FileProvider authorities and intent filters;
- app links, deep links, notification channels and pending intents;
- backup/export/import code and encrypted-backup compatibility;
- any server-side package allowlists or licensing checks.

The new application ID must be unique and consistent across the manifest and runtime. The original app must remain installed and untouched during the entire migration test.

## Data migration safeguards

1. Do not experiment on the only copy of the user's diary.
2. In the original app, create a fresh backup using the in-app backup screen and copy the resulting file to a second location outside the app's private storage.
3. Validate the JSON envelope, app identifier, schema version, record count, and media payloads before importing. If encrypted, verify that the user knows the required PIN/recovery secret; never ask them to send it in chat.
4. Import only into the separate package build. Do not use "Replace all" in the original app.
5. Compare record counts and representative text/media, then close and reopen the new app and verify persistence.
6. Keep the original app installed and unchanged until the user has independently verified the migrated copy and retained at least one separate backup.
7. Settings, biometric enrollment, Android SharedPreferences, notification schedules, and native-only state may not transfer through a diary JSON backup. They require separate audit and may need manual reconfiguration.

## Stop conditions

- Backup cannot be exported, parsed, decrypted, or validated.
- The package rename changes native bridge behavior or FileProvider access.
- Encrypted backup import fails or media blocks are missing.
- The new package would require uninstalling or overwriting the original package.
- Any proposed test requires clearing app data or modifying the original app before the migration is verified.

## Current decision

First check whether the original release keystore can still be recovered from the original development machine, a protected password manager/backup, or the private CI signing setup. If not, the separate-package migration route is the only practical way to test a new signed build while preserving the installed app. This route needs explicit owner approval before changing the package ID or building a second app.
