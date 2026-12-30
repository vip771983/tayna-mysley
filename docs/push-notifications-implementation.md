# Push notifications — technical audit and implementation plan

Date: 2026-12-23
Repository: vip771983/tayna-mysley
Working branch: feature/theme-system-v1

## 1. Scope

Add server-controlled diary reminders delivered through Firebase Cloud Messaging (FCM), while preserving the existing local Android reminder feature. The first release should support one evening reminder per installation, suppress it when the user has made an entry for the current local date, and avoid sending the diary text or other sensitive content to the server.

This document records an audit and a staged plan. It does not claim that FCM has been implemented or deployed.

## 2. Findings from the uploaded preview APK

Package: com.myslei.diary. The APK contains a single small classes.dex and the WebView assets.

Native classes/strings found in DEX:
- com.myslei.diary.MainActivity and MainActivity$VedaBridge
- com.myslei.diary.ReminderScheduler
- com.myslei.diary.Notifications
- com.myslei.diary.AlarmReceiver
- com.myslei.diary.BootReceiver
- Android AlarmManager, NotificationManager, NotificationChannel and POST_NOTIFICATIONS references
- no FirebaseMessagingService, FirebaseMessaging, Firebase SDK or WorkManager references were found in this APK.

The WebView reminder UI in assets/js/app.js:
- defaults to disabled, 21:00, all seven days;
- stores settings under IndexedDB Settings key "reminders";
- supports selected days, time, sound, custom sound and pin reminder;
- sends the settings to the native bridge through VedaBridge.remindersSync(...);
- requests notification permission and exact-alarm permission when reminders are enabled;
- has a test notification action and notification launch-action routing.

The local database in assets/js/db.js is IndexedDB "veda_diary" with "settings" and "entries" stores. Entry metadata includes date and created_at. Diary content fields can be encrypted; entry text must never be sent to the push backend.

The successful entry-save path in assets/js/app.js is saveEntry(), after await Entries.save(...). The entry date may be a historical date selected by the user, so a future activity marker must only be sent when the saved entry's date equals the device's current local date.

## 3. Reference app APK — updated structural findings

The user confirmed that the uploaded file `My+Diary+-+Daily+Diary+Journal_1.04.16.0813_APKPure.apk` is the intended My Diary reference discussed from Google Play.

The uploaded APK contains six DEX files. App-owned DEX class descriptors include:
- `app.gulu.mydiary.firebase.DiaryMessagingService`
- `app.gulu.mydiary.firebase.FCMNotificationWorker`
- `app.gulu.mydiary.firebase.PushData`
- `app.gulu.mydiary.activity.BackupMainSettingActivity`
- `app.gulu.mydiary.activity.ExportActivity`
- `app.gulu.mydiary.achievement.AchievementManager`
- `app.gulu.mydiary.theme.ThemeStoreActivity`
- `app.gulu.mydiary.widget.CalendarWidgetProvider`, `MoodWidgetProvider`, `WidgetProviderPhoto`, `WidgetProviderQuote`, `WidgetProviderToday` and `WidgetProviderCount`
- `app.gulu.mydiary.activity.ChallengeActivity` and `Quiz7DayActivity`
- `app.gulu.mydiary.adapter.IdeaPageAdapter`

Firebase Messaging and WorkManager-related components/dependencies are also present. The APK includes JSON catalogs for skins, backgrounds, fonts and stickers, plus quote catalogs in 13 language directories.

There is an unresolved identifier discrepancy: the Google Play URL supplied by the user used `com.highsecure.mydiary`, while the uploaded APK's app-owned DEX namespace is `app.gulu.mydiary`. The reason is not established by this structural audit. Treat the uploaded file as the user-confirmed reference binary, but do not claim its binary applicationId/signature has been matched to the Play listing until the binary manifest and signing identity are verified.

This is a structural audit, not a complete decompilation. The presence of FCM/Worker classes confirms that the client contains those modules, but does not reveal the server protocol, scheduling rules, payload contract or delivery policy. Those must not be guessed or copied. See `docs/reference-app-audit-and-roadmap.md` for the wider feature comparison and implementation plan.

## 4. Build pipeline constraint

The current preview build workflow calls tools/build_preview_apk.py. That script:
- reads release/Tayna-mysley-0.95.apk as the base;
- replaces only the assets/ tree;
- retains the original Android manifest, resources and DEX;
- does not compile Java/Kotlin sources.

No rebuildable Android Java/Kotlin/Gradle project was found in the repository audit. Therefore FCM cannot be added to the existing APK by editing WebView assets alone. A native Android source project must be recovered or reconstructed, and the build pipeline must be upgraded to compile and package it.

## 5. Proposed architecture

### Android client
1. Keep ReminderScheduler and all current local reminder settings and behavior.
2. Add Firebase Messaging dependency and a VedaMessagingService extending FirebaseMessagingService.
3. Register the FCM token and token refreshes with the backend.
4. Generate a cryptographically random installation identifier and persist it locally. In the current no-auth mode, server-side reminder identity is per installation, not per person/account.
5. On successful saveEntry(), send only installation_id, local_date (YYYY-MM-DD) and IANA timezone to the backend, and only if the saved entry date is today's local date.
6. Never send entry text, topic, mood, photos, voice, or other diary content.
7. Add notification channels, POST_NOTIFICATIONS runtime permission handling for Android 13+, token invalidation handling, and safe tap routing into the diary.
8. Preserve existing local reminder behavior; server push must not create duplicate local reminders.

### Backend
1. Add persistent storage for installations, FCM tokens, timezone, last_entry_local_date, notification preferences and per-day send idempotency.
2. Add authenticated or installation-secret-protected endpoints for token registration, token refresh/removal, activity marker and preferences. A bare client-supplied installation ID alone is not sufficient authentication against spoofing.
3. Use Firebase Admin SDK on the server. Keep service-account credentials outside the repository with restrictive file permissions or systemd credentials.
4. Run a daily scheduler that evaluates each installation at its configured local evening time.
5. Suppress delivery when last_entry_local_date equals the current local date for that installation.
6. Store a per-installation/per-local-date send record before or atomically with dispatch to prevent duplicate reminders. Remove invalid FCM tokens based on FCM error responses.
7. Respect opt-out and notification permission state; the OS remains authoritative about whether a notification can be displayed.

### MVP behavior
- One evening reminder per day.
- Default time: 20:00 local time (product decision to confirm; historical discussion also mentioned 20:00 Moscow time).
- No reminder if an entry was saved for the current local date.
- One neutral message initially.
- No discount campaigns or return-after-inactivity segments in MVP.

## 6. Server audit

The current /opt/veda-backend/server.py is a small HTTP gateway stub:
- /api/auth/mode returns noauth=true;
- /api/auth/me returns a fixed local user;
- POST handlers do not persist data;
- no database is configured in this service.

Therefore the existing backend cannot currently track per-installation activity or send FCM. Implement a separate persistence layer and endpoints only after selecting the storage and deployment approach. Do not treat the fixed local user as a unique identity for every installation.

## 7. Required next stages

P0 — Native source and build recovery
- Recover original Java/Kotlin/Gradle project if available; otherwise reconstruct the native wrapper from the APK and document the reconstruction.
- Verify current bridge methods and alarm behavior from source/decompiled code.
- Upgrade CI to build the native Android project, not just replace assets.
- Verify that current local reminders still work after rebuild.

P1 — FCM client
- Create/choose Firebase project for this app.
- Add Android app package com.myslei.diary and correct signing fingerprints.
- Add google-services configuration without committing private service-account credentials.
- Implement FCM token registration, refresh and message handling.
- Test foreground, background, force-stopped behavior, reboot, token rotation and Android 13+ permission denial.

P2 — Backend
- Implement durable installation/token/activity storage and FCM dispatch.
- Add dry-run mode, delivery logs without diary content, duplicate protection and invalid-token cleanup.
- Test timezone boundaries and historical-date entries.

P3 — Rollout
- Test on a separate preview APK and test Firebase project first.
- Do not deploy to production or modify main until explicitly approved.
- Roll out gradually and retain the local reminder system as fallback.

## 8. Safety and privacy constraints

- No diary text or sensitive content leaves the device.
- FCM tokens and installation identifiers are operational identifiers and must be protected.
- Do not expose Firebase Admin service-account keys in chat, GitHub or APK.
- Do not assume one installation equals one user.
- Do not send duplicate reminders for the same installation and local date.
- No production deployment until the full client/backend flow has been tested.
