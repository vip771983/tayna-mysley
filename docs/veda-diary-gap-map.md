# MindLog vs My Diary — КАРТА «что у них есть, а у нас нет»

Дата: 26.09.2026 (заход 38в). Источник: декод их APK (`/tmp/md-res`, AndroidManifest ~70 activity + 7 виджетов),
разбор Клёвы + проверка нашего кода Кодером.
Наш код: `/root/.openclaw/workspace-coder/veda-diary/` (UI-источник — `webapp/`, копия в APK — `android/assets/`).

## 0. Важное уточнение по detail-экрану (проверено)

Свайп-просмотр у НАС УЖЕ ЕСТЬ — переписывать с нуля НЕ надо:

| Что | Где |
|---|---|
| экран | `webapp/index.html:350` `<section id="screen-detail">` (тулбар 56dp, `#btn-detail-{back,eye,more,edit}`, `detail-pager`, нижняя панель `#btn-detail-prev/next` + `#detail-pos`) |
| логика | `webapp/js/app.js`: `openDetail()` :4265, `renderDetail()` :4275, `detailGo()` :4347, `initDetailSwipe()` :4372, `toggleEyeCare()` :4411, `openDetailMore()` :4419, `initDetail()` :4454 |
| в APK | **есть**: в `media/poc/veda-diary-v0.55.apk` → `assets/index.html` содержит `screen-detail` (1), `assets/js/app.js` — `openDetail` (2), `btn-detail-edit` (1) |
| отчёт | `analysis/veda-diary-v055-report.md` (smoke 349/349, +11 проверок v0.55) |

Осталось по нему (не переделка, а доводка): **шрифт Roboto** (уже базовый с v0.54 — применить и к этому экрану,
если где-то остался фолбэк) и **размеры из п. B** (тулбар 56dp/иконки 24dp/тексты 12–16sp — в основном уже
в блоке «v0.55: РАЗМЕРЫ КАК У НИХ»), + гарантировать попадание в APK при каждой сборке (проверять grep'ом по
распакованному APK, как сейчас).

## 1. Наши экраны сегодня (10) — их ~70 activity

`screen-{auth,lang,main,editor,calendar,stats,achieve,templates,account,detail}`
+ оверлеи: `about-,ach-,backup-,chall-,chall-win-,drawer-,draw-,lock-,mood-,photo-,recovery-,settings-,style-`(popup/overlay)
+ «Темы»/«Магазин стикеров» (`#content-overlay`, `#sticker-overlay`, движок `js/content-engine.js`).

## 2. КАРТА по этапам (порядок = приоритет)

Легенда: ❌ нет · ⚠️ частично · ✅ есть.

### ЭТАП B — v0.56 (следующий заход)

| # | Их фича | Их activity/ресурс | У нас | Где делать |
|---|---|---|---|---|
| 1 | **Напоминания**: время, пин-напоминание, рингтон | `SettingNoticeActivity`, `SettingPinReminderActivity`, `SettingRingtoneAudioActivity`, `AlarmReceiver`; permissions `SCHEDULE_EXACT_ALARM`, `USE_EXACT_ALARM`, `POST_NOTIFICATIONS` | ❌ (grep `reminder` = 0 во всех слоях; были в v0.2 и удалены 01.09 по фидбеку) | Java: `AlarmReceiver`/`ReminderScheduler` + `BroadcastReceiver` в манифесте; JS: экран настроек напоминания (`#settings-overlay`) |
| 2 | **Уведомления/push-канал** + открытие записи тапом по уведомлению | `NotiReceiverActivity` | ❌ (`notification` = 0) | Java: NotificationChannel + PendingIntent с extra-флагом → `VedaBridge.getLaunchAction()` → SPA открывает запись/редактор |
| 3 | **Закрепление записи сверху** + свайп-действия по карточке (закрепить/удалить) + диалог сортировки ленты | `ic_swipe_stick_top`, `ic_swipe_delete`, `dialog_home_sort` (по дате / по изменению / закреплённые) | ⚠️ только удаление (класс `.entry-card` + `makeEntryCard()`), закрепления/сортировки нет | JS: поле `pinned` в записи (IDB, `js/db.js` Object.assign), рендер `renderFeed()`, свайп-жест на карточке, `#sort-popup` |
| 4 | **Теги**: список/добавить/переименовать/удалить, «популярные теги», поиск по тегам | `TagSettingActivity`, `TagDetailActivity`, `hot_tags` | ❌ (совпадения grep `tag` — только DOM `tagName`) | JS: экран `#screen-tags` + `#screen-tag` (по аналогии с `screen-templates`), поле `tags: []` в записи |
| 5 | **Поиск по записям** | поиск в ленте | ❌ (grep `search` — только `URLSearchParams`) | JS: строка поиска в шапке ленты + фильтр `renderFeed()` по тексту/теме/тегам |

### ЭТАП C — v0.57

| # | Их фича | Их activity | У нас |
|---|---|---|---|
| 6 | **Галерея дневника**: фото/видео записи, плеер, вкладки image/video | `DiaryGalleryActivity`, `GalleryActivity`, `VideoPlayerActivity`, `tab_image/tab_video` | ❌ (фото есть внутри записи — `photo-overlay`, но галереи нет) |
| 7 | **«В этот день»** | `OnThisDayActivity` | ❌ |
| 8 | **Цитаты**: цитата дня + избранное, 13 языков | `QuoteActivity`, `QuoteFavoriteActivity`, `assets/quote/*` | ❌ (их папка `assets/quote` уже лежит в `poc-mydiary/assets/quote/` — можно переиспользовать) |
| 9 | **Превью записи + шаринг картинкой** | `DiaryPreviewActivity` | ❌ (шаринг текстом — ✅ в `openDetailMore()`) |

### ЭТАП D — v0.58

| # | Их фича | Их activity | У нас |
|---|---|---|---|
| 10 | **Обрезка фото** (`CropActivity`, `CropActivityForBgCustom`, `CropActivityForAvatar`) + «украшение» (`PhotoBeautifyActivity`, LUT) | — | ⚠️ LUT-движок уже есть (`poc-mydiary/`, 18 фильтров) — нет UI-кропа |
| 11 | **Свои фоны из галереи** (`user_background_tip`) | — | ⚠️ фоны есть в «Темах», своих из галереи — нет |
| 12 | **Экспорт записей** | `ExportActivity` | ⚠️ только JSON-бэкап (`#backup-popup`, экспорт/импорт) |
| 13 | **Настройки**: формат даты/времени, «сохранить предыдущий фон/шаблон», «пропустить выбор настроения», стиль настроения (`MoodStyleActivity`), «настроение в календаре», язык | — | ⚠️ есть: стиль настроения (`#style-popup`), язык (`LANGS/I18N`, `#screen-lang`); остального нет |
| 14 | **Блокировка**: восстановление по e-mail/секретному вопросу, вход графическим ключом и паролем | `PrivateSetEmail/Question`, `PrivateGetPwd*`, `UnlockPatternActivity`, `UnlockPwdActivity` | ⚠️ есть PIN + биометрия + AES + `#recovery-popup` (код восстановления, v0.53) — дополнить восстановлением |

### ЭТАП E — v0.59

| # | Их фича | Их activity | У нас |
|---|---|---|---|
| 15 | **7 виджетов**: Lite, Mood, Count, Calendar, Quote, Today, Photo (+ `WidgetActivity`, `WidgetMessageActivity`) | — | ❌ (в `android/` только `MainActivity`) |
| 16 | **Онбординг**: Welcome, WelcomeIntroBanner, анкета при первом запуске | — | ⚠️ только выбор языка |
| 17 | **Гайд по редактору** | `EditGuideActivity` | ❌ |
| 18 | **FAQ-центр** | `FAQActivity`, `FAQADetailsActivity` | ❌ (у нас «О нас» — `#about-overlay`) |
| 19 | **«Сообщить о проблеме» / «Связаться с нами»** | `ReportIssueActivity` | ❌ |
| 20 | **Пожертвование** | `DonateActivity` | ❌ |
| 21 | **PRO-подписка**: лендинги (Black Friday, Christmas, New Year, Autumn, Valentine, Spring, Easter, Back to School, Midyear, Full Moon, «для лояльных») + управление/отмена/фидбек + «Восстановить покупку» | `VipBillingActivityB`, `SettingSubs*` | ❌ (у нас Pro-бейджи в паках стикеров/смайлов — витрина есть, биллинга нет) |

⚠️ Рекламные SDK (AppLovin/ByteDance/Facebook/PubMatic/Fyber/Vungle) **НЕ тащим** — только экраны подписки.

## 3. Их детали ленты, которые надо повторить

- заголовок года — 12sp, цвет `text-54`;
- номер дня — 28sp medium/bold, месяц — 12sp;
- скругление карточки — 8dp, отступы — 16dp;
- свайп-действия — круги 56dp.

Статус у нас: базовые размеры уже внесены блоком «v0.55: РАЗМЕРЫ КАК У НИХ» в `webapp/css/style.css`
(тулбар 56dp, карточка 8/16/12dp, день 28sp medium + месяц 12sp, тексты 12/14/16sp, пункт drawer 48dp).
Осталось: год 12sp/`text-54`, отступы 16dp, круги свайп-действий 56dp — делать **вместе с этапом B п.3**
(свайп-действия), чтобы не плодить промежуточные версии.

## 4. Что у нас УЖЕ есть и повторять не надо

Roboto (400/500/700) · их размеры (48/56dp, 12/14/16sp, 28sp) · темы Hot/Dark/Light/Фоны/Шрифты ·
«Магазин стикеров» (46 паков) · 9 смайлов + 8 наборов стиля настроения · ИИ-собеседник (✨ тема/текст/шаблон) ·
шаблоны (8) · достижения (15, с прогрессом) · статистика настроения · календарь + запись за дату ·
серия дней · голос/фото/рисование в записи · просмотр записи со свайпом · PIN + биометрия + AES + код
восстановления + шифрованный бэкап · i18n-каркас (ru/en/es/zh/de) · слайд-переходы · «беречь глаза».

## 5. Правила заходов по этапам

- один этап = одна версия + APK + скрины (B → C → D → E), между этапами отчёт;
- в отчёте по каждому этапу: что из их фич сделано, что осталось, **где именно (файл/функция)**;
- перед сдачей: `content_smoke` + `smoke_test` + `pytest` + проверка **внутри собранного APK** (grep по
  распакованным `assets/`), `android/assets` синхронизирован (md5);
- рутина — рутинерам (`coder-free-1`/`coder-free-2`), по одной задаче за раз, сложное/архитектурное — сам.

---

## 6. Обновление 02.10.2026 — свежий декод их APK (apktool 3.0.3, `/tmp/md-res`)

Пакет `app.gulu.mydiary`, версия **1.04.16.0813** (versionCode 10382), minSdk 24, targetSdk 36, 6 dex, R8-обфускация.
Объём декода: **694 layout-файла**, ~70 activity, 7 виджетов (+ layout'ы todo/tag/audio), assets 8.5 МБ.

### 6.1 Новое/уточнённое к карте выше

- **Облако и аккаунты — у нас НОЛЬ (самый крупный непокрытый блок):** `activity_sync`, `BackupMainSettingActivity`,
  диалоги `dialog_backup_signin_dropbox` / `dialog_backup_signin_google`, permissions `AUTHENTICATE_ACCOUNTS`,
  `READ_SYNC_SETTINGS`, `WRITE_SYNC_SETTINGS`; push — `DiaryMessagingService` (Firebase).
  Их бэкап: Dropbox / Google Drive. У нас — только локальный шифрованный JSON (`#backup-popup`).
- **Напоминания/уведомления (подтверждено):** `AlarmReceiver`, `HourJobService`, `NotiReceiverActivity`,
  `layout_notfication_pin_reminder`, `layout_notfication_headsup`, `layout_notfication_headsup_achievement`
  (уведомление о достижении), `dialog_reminder_phrase`, `SettingRingtoneAudioActivity` + `activity_select` /
  `single_choice_audio` / `record` + панель поиска аудио (свой звук напоминания).
- **Медиа/галерея/плеер:** `DiaryGalleryActivity`, `GalleryActivity`, `VideoPlayerActivity`, `MediaSelectActivity`,
  `media_grid_item`, `exo_player_*` (ExoPlayer), `widget_audio`.
- **Редактор — «украшения»:** `decoration_*` (эмодзи / стикеры / шаблоны как слои), `view_photo_editor_{image,text,emoji}`,
  `action_item_text_beautify`, `action_drawbg_layout` + `drawbg_entry_item` (фон конкретной записи),
  `MoodStyleActivity` (стиль настроения — у нас есть), `EditGuideActivity` (гайд по редактору — нет).
- **Превью записи:** `DiaryPreviewActivity`, `achievement_watermark` (водяной знак), `diary_background_layout`.
- **Шаблоны:** `TemplateActivity`, `TemplateListActivity`, `TemplateCreateActivity` (+ `tpl_item_content`,
  `tpl_list_item`) — у нас 8 шаблонов ✅, конструктор своих ⚠️.
- **Стикеры:** `StickerActivity`, `StickerDetailActivity`, `decoration_pack_sticker_item`, `user_sticker_*`
  (свои стикеры) — магазин у нас ✅ (46 паков), «свои стикеры» ❌.
- **Темы/скины/фоны:** `activity_theme_gallery`, `activity_theme_store`, `theme_page_item`, `skin_category_item`,
  `dialog_new_skin`, `dialog_new_bg`, `user_background_item*` — 46 тем у нас ✅, свои фоны из галереи ⚠️.
- **Испытания/опросы:** `ChallengeActivity` + `challenge_gift_activity`, `QuizActivity`, `Quiz7DayActivity`,
  `QuestionnaireActivityTestBase`, `UserSurveyActivity` — испытания у нас ✅, викторины/опросы ❌.
- **Теги/поиск/сортировка:** `activity_tag_setting`, `activity_tag_detail`, `main_search_tag_text`,
  `layout_search_panel`, `dialog_home_sort`, `ic_swipe_stick_top`, `ic_swipe_delete` — ❌ (кроме свайп-удаления).
- **Блокировка:** `layout_password_input`, `layout_password_keyboard`, `activity_unlock_pattern` (графический ключ),
  `activity_unlock_pwd`, `activity_private_set_email` / `_question`, `activity_private_get_psd_*`,
  `biometricprompt_layout_fingerprint_dialog` — у нас PIN + биометрия + AES + код восстановления ✅,
  графический ключ и восстановление по e-mail/секретному вопросу ❌.
- **Экспорт:** `ExportActivity`, `export_format_layout`, `import_format_layout` — у нас JSON ⚠️ (форматов нет).
- **PRO/биллинг:** `VipBillingActivityB(+TestA/B)`, `SettingSubs*`, ~20 вариантов `pro_sku_layout*` (сезонные лендинги:
  Black Friday, Christmas, New Year, Halloween-«Full Moon», Spring, Easter, Back to School, Midyear, Thanksgiving, Valentine,
  «для лояльных»), `DonateActivity`, `dialog_remove_ads` — у нас витрина бейджей ⚠️, биллинга нет ❌.
- **Прочее:** `FAQActivity` / `FAQADetailsActivity`, `ReportIssueActivity`, `activity_internal_browser`,
  `activity_welcome` + `welcome_intro_banner` (онбординг-баннеры), `activity_main`, `MineActivity`, `UserInfoActivity`.
- **Виджеты:** `widget_provider_{lite,mood,count,calendar,quote,today,photo}.xml` = 7 штук + layout'ы
  `widget_layout_{lite,mood,count,calendar,quote,today,photo}` и дополнительные `widget_todo*`, `widget_tag`,
  `widget_audio`, `widget_info_layout`, `widget_title` (похоже, до 10 типов).

### 6.2 Данные-ассеты, которые можно забрать как есть

`assets/quote/` (13 языков, 13 файлов) · `assets/filter.json` (LUT-фильтры) ·
`assets/config_{skin,sticker,background,font}.json` · `assets/diary_emoji_map.xml` (карта эмодзи) ·
`assets/currency.json` · `assets/dic/` (словарь) · `assets/values/` (25) · `assets/images/` (34) ·
`assets/fonts/` (28) · `assets/anim/` (1). Часть уже лежит у нас в `poc-mydiary/assets/`.

### 6.3 Что НЕ тащим

Рекламные SDK: PubMatic, InnerActive, Fyber/FairBid, Vungle, ByteDance/Pangle, Facebook Audience Network, AdMob
(`assets/ad.html`, `mraid3.js`, `omsdk-v1.js`, `audience_network.dex` 4.8 МБ, `activity_debug`, `home_*_ad`).
Плюс из разрешений — `ACCESS_ADSERVICES_*`, `SYSTEM_ALERT_WINDOW`, `REQUEST_IGNORE_BATTERY_OPTIMIZATIONS`.
