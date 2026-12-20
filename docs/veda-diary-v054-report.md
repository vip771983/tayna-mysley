# Заход 38 — v0.54 «Как у них: Темы + Магазин стикеров + Roboto + их размеры + фикс ошибки в APK»

Дата: 26.09.2026. Отчёт: что сделано, какие файлы, результаты проверок, скриншоты, APK.
Правки ТЗ учтены: «не применять растяжение картинки никогда» (06:32) и «их шрифт и их размеры» (06:38).

## 1. Главный фикс — ошибка в APK (fetch на file://)

**Было:** в APK страница открыта по `file://`, где `fetch()` не работает
(`Fetch API cannot load file:///android_asset/… — URL scheme "file" is not supported`).
И `content-engine.js`, и `skins-poc.js` грузили локальные JSON через `fetch()` → движок падал
в необработанное исключение (`Cannot read properties of undefined (reading 'showList')`) — это
и была «ошибка», которую видел Алексей.

**Стало (три уровня):**
1. Локальные каталоги — **JS-файлы-глобалы**, без fetch:
   `webapp/assets/content/configs.js` → `window.__VEDA_CONTENT__` (catalog + 6 их конфигов + шрифты + testPhoto, 126 КБ)
   и `webapp/assets/my-skins/catalog.js` → `window.__VEDA_MY_SKINS__`. Собирает
   `poc-mydiary/tools/stage_webapp_content.py::write_js_globals` (пересборка воспроизводима).
   Подключение в `index.html` — инлайном с поправкой пути, как `assetUrl()` в app.js
   (в APK webroot = `assets/` → `content/configs.js`).
2. `fetchJSON()` (движок) и `HybridLoader.json()` (гибридный загрузчик) сначала смотрят в глобал,
   fetch — только для http(s)/догрузки; всё в `try/catch`; `ContentEngine.summary()` больше не падает
   без каталогов (нулевая сводка + warnings).
3. `skins-poc.js` переписан (глобал вместо fetch, без оверлея, всё в try/catch).

Проверено на реальной структуре APK (`file:///…/android/assets/index.html`): каталоги поднимаются
(скины 3/95, паки 46), JS-ошибок 0, битых локальных файлов 0.

## 2. Шрифт — их Roboto (Rubik убран)

- Их тема задаёт `fontRegular="sans-serif"` (Roboto Regular 400), `fontMedium="sans-serif-medium"` (500),
  `fontBold` (700). Наш Rubik был ошибкой.
- Положил `Roboto-Regular.ttf` / `Roboto-Medium.ttf` / `Roboto-Bold.ttf` (Apache-2.0, repo googlefonts/roboto)
  в `webapp/fonts/` + `android/assets/fonts/` и подключил `@font-face` (400/500/700) — в APK без интернета
  выглядит одинаково. Базовые правила (`html, body`, кнопки/инпуты) → `'Roboto', …`.
- Шрифт ТЕКСТА записи (их 28 шрифтов из `config_font`) остаётся отдельным выбором в «Темы → Шрифты».

## 3. Размеры — их (dp/sp → CSS px 1:1)

Тулбар `actionBarSize` **56dp** (+`flex: 0 0 auto`, иначе флекс сжимал его до 35px), иконочные кнопки 56×56dp
с иконкой 24dp; табы-категории **48dp**; карточка записи — радиус **8dp**, внешние 16dp, внутри 12dp;
номер дня **28sp** medium, месяц **12sp**, год **12sp** (было 21.5/29.5px); тексты 12/14/16sp
(пункты меню — 14sp); пункт бокового меню **48dp** c иконкой 24dp и сдвигом 16dp.

## 4. Анти-растяжение (правка ТЗ 06:32) — картинка никогда не растягивается и не обрезается

- В сетках каталога: `object-fit: contain`, высота блока = пропорции картинки (никаких фиксированных
  аспектов у картинок; `aspect-ratio` оставлен только у цветных градиентных плашек — там картинки нет).
- Применённая обложка (лента + шапка меню): блок шириной 100%, `aspect-ratio: var(--content-cover-ratio)`
  (= naturalWidth/naturalHeight, ставит JS), `background-size: contain`, по центру, фон блока — тема.
  `#feed-hero` при применённой обложке снова показывается (блок «обложка дневника»), фейд/наложение ленты
  снимаются, чтобы картинка была видна целиком.
- Нигде cover и нигде `100% 100%`.

**Таблица измерений в браузере** (412×915, dsf=2; «блок» — фактический размер элемента):

| Картинка | Натуральный размер | Блок в сетке | ratio картинки | ratio блока | object-fit |
|---|---|---|---|---|---|
| christmas (скин) | 1080×948 | 121×106 | 1.1392 | 1.1393 | contain |
| sakura (скин) | 1440×1600 | 121×134 | 0.9000 | 0.9000 | contain |
| bg16 (фон, «Cute») | 384×576 | 121×181 | 0.6667 | 0.6667 | contain |
| применённая обложка (#feed-hero) | 1440×1312 | 412×375 | 1.0976 | 1.0976 | contain |
| то же в шапке меню (`aspect-ratio`) | 1440×1312 | — | 1.0976 | 1.0976 | contain |

Отклонение ≤ 1px / ≤0.0001 по соотношению; обрезки и искажений нет (ни cover, ни 100% 100%).

## 5. UI «как у них» (без слова «скины»)

- Drawer: **«Темы»** (`#dr-theme`, без бейджа) + **«Магазин стикеров»** (`#dr-stickers`, маска
  `assets/ui/masks/sticker.png`); пункта «Контент и стили» нет.
- **«Темы»**: ← + «Темы» + «Сбросить», вкладки Hot / Dark / Light + Фоны + Шрифты, сетка обложек,
  тап = палитра + обложка; «Фото · фильтры» — кнопкой в футере.
- **«Магазин стикеров»**: «Стикеры» / «Мой стикер»; 46 паков, бейджи Pro|Free (45 премиум по их конфигу),
  «Получить сейчас» у премиум; пустой стейт «Без стикеров»; «Нарисуйте свои собственные стикеры прямо сейчас».

## 6. Файлы

| Файл | Что |
|---|---|
| `webapp/index.html` | «Темы» без бейджа, лоадер глобалов, версия 0.54, без `#skins-overlay` |
| `webapp/js/app.js` | клик «Темы» → экран тем; `window.VedaApp{setTheme,toggleTheme}`; день = 28sp номер + 12sp месяц |
| `webapp/js/content-engine.js` | глобалы вместо fetch, экраны «Темы»/«Магазин стикеров», `applyCover/clearCover` c `aspect-ratio` |
| `webapp/js/skins-poc.js` | переписан без fetch, без оверлея |
| `webapp/css/style.css` | Roboto `@font-face` + базовые правила; блок «v0.55: РАЗМЕРЫ КАК У НИХ» |
| `webapp/css/content.css` | contain вместо cover, блок обложки `aspect-ratio`+contain, стили магазина |
| `webapp/fonts/Roboto-{Regular,Medium,Bold}.ttf` | их базовый шрифт (новые) |
| `webapp/assets/content/configs.js`, `webapp/assets/my-skins/catalog.js` | НОВЫЕ: каталоги-глобалы |
| `webapp/assets/ui/masks/{sticker,emoji_emotions}.png` | НОВЫЕ маски |
| `poc-mydiary/tools/stage_webapp_content.py` | генерация глобалов + `test/photo.jpg` |
| `webapp/content_smoke.py` | 41 проверка (в т.ч. пропорции 3 картинок, отсутствие cover/100% 100%, блок file://) |
| `webapp/smoke_test.py` | 343 проверки (Roboto, их размеры, анти-растяжение, обложка contain) |
| `webapp/diag_v054.py`, `webapp/shots_v054.py` | диагностика и скриншоты |
| `android/AndroidManifest.xml`, `android/build.sh` | versionCode 54 / versionName 0.54 |
| `android/assets/` | синхронизировано (md5 index/css/js/assets/fonts совпадают) |

## 7. Проверки

- `webapp/content_smoke.py` — **41 ok / 0 fail**: каталоги, 95 скинов, фоны/шрифты, 46 паков, 18 LUT,
  гибридная догрузка + кеш + офлайн, блок file://, пропорции 3 картинок, «нет cover / нет 100% 100%».
- `webapp/smoke_test.py` — **343 passed / 0 failed** (их размеры, Roboto 400/500/700, анти-растяжение,
  cover→contain, обложка в ленте и шапке = пропорции картинки; старые проверки размеров пересчитаны под их dp/sp).
- `node --check` / `py_compile` — OK. Прод-веб 0.54 отдаётся (деплой авто). `android/assets` синхронизирован.
- APK: `bash android/build.sh` — OK; `apksigner verify` — OK (та же подпись, ставится поверх).

## 8. Скриншоты (`/root/.openclaw/workspace/media/poc/`)

`veda-v0.54-{drawer,themes-hot,themes-bg,stickers-packs,stickers-mine,feed-skin}-{dark,light}.png` (12)
+ `veda-v0.54-file-apk.png` (структура APK на file://).

## 9. APK

`/root/.openclaw/workspace/media/poc/veda-diary-v0.54.apk` — 17 200 067 Б, versionCode 54 / versionName 0.54,
подписан debug-ключом (CN=Veda Diary Dev, SHA-256 `6a4ac8bc…`), внутри Roboto-шрифты и каталоги-глобалы.

## 10. Ограничения

- Обложки паков стикеров — синтезированные плейсхолдеры (картинок стикеров в их APK нет, имена обфусцированы).
- В базовом наборе 15 из 46 обложек Hot, 33 фона, 26 шрифтов — остальное догружается по сети/кешу.
- Локальные `.acv`-кривые на `file://` не грузятся (нужен fetch бинарника); Hald CLUT/1D-кривые офлайн ок.
- Иконки новых кнопок (просмотр записи) — трафареты Material Symbols, как у нас в остальном UI.
- Тематические арт-картинки приложения (`header-bg.jpg`, `theme/*.jpg`) продолжают жить по своей схеме v0.50
  (полоса 58vh); запрет на растяжение применён к контент-экранам из ТЗ («сетки каталога», «применённая обложка»,
  «слайдеры/превью»). Если Алексей захочет те же пропорции и для тематических фонов — отдельная мелкая правка.
