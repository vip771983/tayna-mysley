# Каталог оформления — технический статус

Обновлено: 2026-12-21. Ветка: `feature/theme-system-v1`.

## Сводка

- Описаний тем в `configs/config_skin.json`: 47.
- Уникальных идентификаторов в группах: 92.
- Локально упакованных основных изображений: 16.
- Тем без основного локального изображения: 31.
- Повторяющихся идентификаторов внутри категорий: 0.

## Локальные изображения

Встроенные изображения регистрируются в `content/catalog.json → base.skins`. Это важно: если забыть регистрацию, WebView ошибочно считает локальную картинку облачной и показывает плейсхолдер без настроенного удалённого источника.

Локальные ID: boat, bonfire, butterfly, christmas, darkblue, flowersea, forest, lightblue, meteorcat, mountain, pink, pinkcloud, pinksky, rain, sakura, winter.

Отдельное изображение плитки: `meteorcat_tile.webp` (группы hot и dark). Для остальных тем UI должен использовать основное изображение как fallback.

## Требуют графики

Следующие темы описаны палитрами, но не имеют основного файла в APK: angel, aurora, autumn, castle, classroom, ellflower, fairy, ferriswheel, ginkgo, halloween, heartballoon, jellyfish, lotus, magicbook, moon, moonjellyfish, piano, pinkscene, rabbit, redhouse, redmaple, rose, seadeer, seagull, seasidetown, seasidetrain, skypiano, squirrel, tulips, warmcorner, whale.

Их нельзя маркировать как полностью готовые визуальные темы до добавления и проверки соответствующих файлов. Не создавать фиктивные изображения или пустые URL.

## Гибридная загрузка

Движок уже поддерживает локальную базу, IndexedDB-кэш, удалённый каталог и загрузку ресурсов по URL. Удалённый адрес задаётся настройкой `content_remote_base`. До предоставления проверенного URL облачного каталога удалённый источник остаётся выключенным; локальные темы должны продолжать работать автономно.

Формат удалённого `content-catalog.json` для скинов: массив `skins` с полями `identify` и `file`. Файлы должны быть доступны по относительным путям, возвращаемым в `file`.

## Синхронизация APK

`configs.js` — встроенная копия конфигураций для Android WebView с `file://`. При изменении любого файла в `content/configs/` нужно пересобирать `configs.js` тем же способом, что используется в release pipeline. Сейчас в этой ветке проверено, что встроенный `config_skin` совпадает с JSON-файлом.

## Автоматическая проверка

Добавлен независимый валидатор `tools/validate_theme_catalog.py`. Запуск из корня репозитория:

```bash
python3 tools/validate_theme_catalog.py
```

Проверяются уникальность `skinId`, ссылки групп на описанные темы, наличие каждого зарегистрированного WebP и tile-файла, совпадение `catalog.json` и `config_skin.json` со встроенной копией в `configs.js`, а также точность счётчика файлов. Валидатор не изменяет файлы.
