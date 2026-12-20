# Рисунки тем — 31 тема без арта (промпты в плоском стиле «как у того приложения»)

_Создано 03.10.2026 по распоряжению Алексея: «Напиши промпты для тем, в которых нет картинок, в плоском арте как у того приложения. Для примера сделай для одной темы любой»._

Палитры взяты 1:1 из их `config_skin.json` (наш `webapp/assets/content/configs/config_skin.json`), размеры ролей — из разбора их APK.

---

## 0. Стиль-ядро (добавлять в КАЖДЫЙ промпт)

Считано с их арта локальной vision-моделью (qwen2.5vl:7b по 3 эталонам: `forest`, `pinkcloud`, `bonfire`):

> **Техника:** плоский вектор, БЕЗ фактур, без акварели, без 3D. **Палитра:** 4–5 цветов, средняя/низкая насыщенность, плавные двухтоновые переходы только внутри крупных заливок, тонкий ровный контур темнее собственного цвета (≈1 % ширины объекта), никакого чёрного жирного обводки. **Композиция:** объект по центру/ниже центра, линия горизонта примерно посередине, 2–3 плана (небо → дальний план → передний), много пустого места (особенно в середине — там UI-текст), симметрия не обязательна. **Детализация:** крупные формы, 3–6 элементов, мелких деталей почти нет — читается в 48 px. **Настроение:** спокойное; время суток чаще рассвет/закат/ночь. **Чего НЕТ:** людей и лиц, текста и цифр, рамок и панелей, теней от объектов, бликов/свечения, шума и текстуры.

**STYLE CORE (вставлять в каждый промпт, EN):**

> Flat vector illustration for a mobile diary app theme. 4-5 colours, medium-low saturation, one soft two-tone gradient inside the large shapes only. Large simple shapes, 3-6 elements, thin even outline about 1% of the shape width in a darker tone of the shape's own colour — never black, never thick. Centred composition, horizon about the middle, 2-3 depth layers (sky, distant layer, foreground), generous calm empty space in the middle of the frame (UI text goes there). Readable at 48 px. No people, no faces, no text, no letters, no numbers, no frame, no border, no card, no panel, no drop shadow, no glow, no 3D, no gloss, no texture, no noise, no watermark.

**NEGATIVE (в поле negative):**

> people, person, face, hands, text, letters, numbers, watermark, logo, frame, border, panel, card, background shape, drop shadow, contact shadow, glow, halo, 3D, glossy gradient, mesh gradient, texture, noise, heavy black outline, thick outline, cluttered composition

**Правило палитры:** фон сцены = их `chBg`, акцентный предмет/свет = `chPrimary`, карточки/средний план = `chCard`. Ничего ярче `chPrimary` в кадре быть не должно.

---

## 1. Палитры и сцены для 31 темы

| # | ключ | тип | chPrimary | chBg | chCard | сцена (одна фраза) |
|---|---|---|---|---|---|---|
| 1 | ellflower | light | #9E67FF | #DCCBFF | #E6DAFF | поле лиловых колокольчиков, солнечный день |
| 2 | warmcorner | dark | #C85A22 | #290F03 | #371404 | тёплый уголок у окна (уже сделан пробно) |
| 3 | meteorcat | dark | #5D63FF | #070A51 | #272A72 | кот на холме смотрит на метеоры |
| 4 | tulips | light | #4AC86D | #DCFAC4 | #ECFCDF | тюльпановое поле, весна |
| 5 | heartballoon | light | #FF9295 | #FEE4E5 | #FDF1F0 | сердце-шарик на нитке в облаках |
| 6 | seasidetown | dark | #8736FF | #2E0D67 | #3F1F78 | ночной приморский городок с фонарями |
| 7 | magicbook | dark | #DE6623 | #0E0D14 | #302722 | раскрытая книга, из неё вылетают искры-звёзды |
| 8 | squirrel | light | #625DC1 | #D5D7FA | #E3E2FF | белка с орехом на ветке |
| 9 | ferriswheel | dark | #4C40FF | #0B1D57 | #1F2D65 | колесо обозрения ночью |
| 10 | seasidetrain | light | #7058E5 | #C8D2F8 | #E1E7FC | поезд вдоль моря, окна, волны |
| 11 | redhouse | light | #41AFF4 | #EAF8FF | #D5EFFF | красный домик у моря, чайки |
| 12 | skypiano | light | #A581FF | #D7D9FC | #EFEFFF | пианино в облаках, ноты-птицы |
| 13 | moonjellyfish | light | #B469FF | #E1C3FF | #ECD8FF | лунная медуза, планктон-звёзды |
| 14 | rose | dark | #DE4858 | #0B0D0B | #2B1313 | одна роза, тёмный фон, капли росы |
| 15 | ginkgo | light | #FFB300 | #FEE4A8 | #FFEFC1 | ги́нкго: веерные листья, ветка |
| 16 | redmaple | dark | #FF723D | #461908 | #532A1B | клён: красные листья, тёплый вечер |
| 17 | whale | dark | #4941D4 | #030326 | #171737 | кит в звёздном океане |
| 18 | seagull | light | #4AB2F3 | #E4F2FD | #D1EBFE | чайка над водой, ветер, бриз |
| 19 | fairy | dark | #37725E | #081714 | #1F3030 | ночной лес, светлячки-огоньки |
| 20 | lotus | dark | #479751 | #0F201C | #1C2C26 | лотос на воде, кувшинки, отражение |
| 21 | jellyfish | dark | #4892E0 | #041235 | #0E1D43 | медузы в глубине |
| 22 | piano | dark | #4941D4 | #030326 | #171737 | рояль в ночном зале, лунный свет |
| 23 | castle | light | #9582FF | #D3D7FA | #E3E3FF | замок на холме, облака |
| 24 | seadeer | light | #588BE5 | #BBD4F9 | #D4E4FA | олень с волнами-рогами (морская сказка) |
| 25 | classroom | dark | #9A6AFF | #15143D | #2E2C6A | вечерний класс: парты, окно, лампа |
| 26 | aurora | dark | #284FD4 | #051142 | #162151 | северное сияние над горами |
| 27 | angel | light | #AA6EC5 | #D5D7FA | #E3E2FF | ангел-крылья из облаков, перья |
| 28 | autumn | light | #F7794F | #FFCDA4 | #FFDDC1 | осень: ковёр листьев, зонт, тёплый свет |
| 29 | moon | dark | #1BA2DE | #062C48 | #0F4973 | полная луна над морем, дорожка света |
| 30 | halloween | dark | #48B6E0 | #031823 | #0D2E3F | тыква-фонарь, летучие мыши, ночь |
| 31 | rabbit | light | #74BD75 | #E4F8C0 | #F3FFDB | кролик в траве, клевер, солнце |

---

## 2. Промпты по темам

Формат: к каждой строке добавляем **STYLE CORE** (раздел 0). Здесь — только «сцена».

### Роли и размеры

| Роль | Имя файла у нас | Размер | Куда |
|---|---|---|---|
| main — фон хедера «Лента» | `skin_<key>_main` | **1080×1080** | `webapp/assets/content/skins/<группа>/<key>.webp` |
| tile — плитка «Темы» (превью) | `skin_<key>_tile` | **1080×1950** (36:65) | там же, `<key>_tile.webp` |
| menu — боковое меню | `skin_<key>_menu` | 840×576 | `assets/theme/` |
| share — «Поделиться» | `skin_<key>_share` | 984×576 | `assets/theme/` |
| new — экран новой записи | `skin_<key>_new` | 960×1920 | `assets/theme/` |

**Композиция main (1:1):** сцена целиком, пустое место в **центре и верхней трети** (там заголовок и счётчики), главный объект — в нижней половине.
**Композиция tile (36:65, вертикаль):** то же настроение, но **другой ракурс/событие**, один читаемый силуэт по центру, пусто в середине, ничего не выходит за края (плитка обрезается по краям на 6 %).

1. **ellflower** — main: `endless field of lilac bluebells and tall grass, soft lilac gradient sky, a few petals drifting in the air, distant hill line`; tile: `close-up of three bluebell stems with dew, blurred field behind, top-down soft light`.
2. **warmcorner** — main: `cosy window nook at night, armchair with knitted plaid, steaming mug on the sill, brass lamp warm glow, rain outside with soft city bokeh`; tile: `top-down close-up of the table by that window: open notebook, pen, mug with marshmallows, corner of the plaid`.
3. **meteorcat** — main: `cat sitting on a round hill watching a meteor shower, deep navy sky with a soft blue gradient, five thin meteor trails, three tiny trees on the hill`; tile: `close-up of the same cat from behind, big round head silhouette against the gradient sky, one meteor trail crossing above`.
4. **tulips** — main: `tulip field in rows, fresh green stems and one coral tulip standing out, soft morning sky, low horizon`; tile: `single tulip close-up with two leaves, dew drop, blurred field behind`.
5. **heartballoon** — main: `pink heart-shaped balloon on a long string floating above soft clouds, tiny clouds like cotton, calm gradient sky`; tile: `heart balloon close-up, string curving, one small cloud behind it`.
6. **seasidetown** — main: `little seaside town at night on a low cliff, purple sky gradient, glowing lanterns, warm windows, calm water with moon path`; tile: `close-up of one lantern-lit house with a curved roof and a wooden pier below`.
7. **magicbook** — main: `open magic book on a dark table, orange sparks and tiny stars flying out of the pages in an arc, candle beside`; tile: `close-up of the book pages with sparks rising, one feather bookmark`.
8. **squirrel** — main: `squirrel with an acorn sitting on a branch, periwinkle-purple sky with soft clouds, a few leaves falling`; tile: `squirrel close-up, big tail curling up, acorn in front paws`.
9. **ferriswheel** — main: `ferris wheel at night in a small fairground, indigo sky gradient, glowing cabins, tiny flags, one tree on the side`; tile: `close-up of one cabin of the wheel with a warm glow inside, sky behind`.
10. **seasidetrain** — main: `small train running along the seashore, soft blue-lilac sky, gentle waves, two gulls, hills in the distance`; tile: `close-up of the train window and the sea beyond, wave crest in front`.
11. **redhouse** — main: `red wooden house on a green hill by the sea, pale blue sky with three clouds, small pier and two gulls`; tile: `close-up of the red house door with a lantern and a bicycle leaning on the wall`.
12. **skypiano** — main: `grand piano standing among soft clouds, lilac sky gradient, musical notes turning into birds flying away`; tile: `close-up of the piano keys with two notes-birds rising`.
13. **moonjellyfish** — main: `luminescent jellyfish floating up through soft lilac clouds, star specks around, gentle gradient`; tile: `close-up of one jellyfish with long glowing tentacles`.
14. **rose** — main: `single deep red rose with a stem and two leaves on a near-black background, soft red glow inside the petals, one fallen petal`; tile: `close-up of the rose bloom, dew drops, dark background`.
15. **ginkgo** — main: `ginkgo branch with fan-shaped golden leaves, warm amber sky, leaves drifting down, soft path below`; tile: `close-up of three ginkgo leaves on a stone, one leaf falling`.
16. **redmaple** — main: `red maple tree on a hill at warm dusk, orange sky gradient, leaves falling, a small path of leaves`; tile: `close-up of a maple branch with orange-red leaves, one leaf spinning down`.
17. **whale** — main: `whale swimming through a starry ocean sky, deep navy gradient, tiny stars and plankton lights, soft cloud-waves`; tile: `close-up of the whale's head and water spout of stars`.
18. **seagull** — main: `seagull gliding over the sea, pale blue sky with light clouds, two smaller gulls behind, wave line`; tile: `close-up of the gull with one wing up, sea horizon behind`.
19. **fairy** — main: `night forest with dark green pines, glowing fireflies in the air, soft path, deep green sky`; tile: `close-up of one firefly and a mushroom at the path edge, fireflies behind`.
20. **lotus** — main: `lotus flower on calm dark water with two lily pads, soft reflection, muted green background`; tile: `close-up of the lotus bloom with one bud beside it, water rings`.
21. **jellyfish** — main: `two jellyfish drifting in deep blue water, light rays from above, small fish silhouettes`; tile: `close-up of one jellyfish, tentacles curving, light rays behind`.
22. **piano** — main: `grand piano in a dark empty hall, moonlight through a tall window, sheet music stand, indigo sky outside`; tile: `close-up of the piano keyboard and a sheet of music in moonlight`.
23. **castle** — main: `soft lilac castle on a hill with round towers and a flag, pale purple sky, two clouds, winding path`; tile: `close-up of one tower with an arched window and a lantern`.
24. **seadeer** — main: `deer with antlers shaped like curling waves standing at the shore, soft blue sky, sea behind, two gulls`; tile: `close-up of the deer's head with wave-antlers, water behind`.
25. **classroom** — main: `evening classroom: rows of desks, big window with indigo sky, one desk lamp glowing, chalkboard, plant on the sill`; tile: `close-up of a desk with an open notebook and the lamp, window behind`.
26. **aurora** — main: `northern lights over dark mountains, deep blue gradient sky, ribbons of green-blue light, calm water reflection`; tile: `close-up of the sky ribbons over a mountain ridge, small tent below`.
27. **angel** — main: `pair of large soft wings made of clouds over a pale lilac sky, feathers drifting, thin halo of light`; tile: `close-up of one wing with falling feathers`.
28. **autumn** — main: `autumn park path covered with leaves, warm peach sky, an open umbrella leaning on a bench, one tree with falling leaves`; tile: `close-up of a knitted scarf, a mug and three leaves on a bench`.
29. **moon** — main: `full moon over calm sea, deep blue gradient, a path of moonlight on the water, two gulls silhouettes`; tile: `close-up of the moon above the water line with the light path and one cloud`.
30. **halloween** — main: `carved pumpkin with a warm candle inside on a porch, dark teal night sky, two bats, bare tree branch`; tile: `close-up of the pumpkin face glowing, bats flying above`.
31. **rabbit** — main: `white rabbit sitting in tall spring grass with clover, light green sky, two butterflies, soft hills`; tile: `close-up of the rabbit's head between grass blades, clover in front`.

---

## 3. ПРИМЕР (полностью) — тема `meteorcat` («Кот и метеоры»)

Палитра: `chPrimary #5D63FF` (индиго-синий), `chBg #070A51` (глубокий тёмно-синий), `chCard #272A72`, текст белый. Тёмная тема → фон кадра = `#070A51`, акцент (метеоры, блики) = `#5D63FF`, средний план = `#272A72`.

### 3.1 main — фон хедера «Лента» (1080×1080)

> Night scene for a diary app theme cover. A round dark hill silhouette across the lower third, a small cat sitting on top of it seen from behind, ears up, tail wrapped around its paws. Above: a meteor shower — five thin straight trails with small diamond heads, drawn in indigo blue #5D63FF, crossing a deep navy sky #070A51. A soft two-tone gradient in the sky: #272A72 near the horizon fading up into #070A51. Three tiny trees on the hill in the same silhouette tone, a few dots of stars. Large shapes, calm empty space in the middle and the upper third of the frame (UI text goes there). Flat vector illustration, 4 colours, thin even outline about 1% of the shape width in a darker tone of the shape's own colour — never black, never thick. Centred composition, readable at 48 px. No people, no faces, no text, no letters, no numbers, no frame, no border, no card, no panel, no drop shadow, no glow, no 3D, no gloss, no texture, no noise, no watermark. Square 1:1.

**Negative:** `people, person, face, hands, text, letters, numbers, watermark, frame, border, panel, card, drop shadow, glow, halo, 3D, glossy gradient, texture, noise, heavy black outline, thick outline, cluttered`

### 3.2 tile — плитка «Темы» (1080×1950, 36:65)

> Same world, different angle: close-up of the cat from behind — a big simple silhouette of the head with two ears, sitting on the hill edge, occupying the lower half. One long meteor trail crosses the sky above its head. Deep navy gradient sky from #272A72 at the valley line to #070A51 at the top, a scatter of small stars, tips of two grass blades in the foreground. Flat vector illustration, 4 colours, same thin darker outline rule, one soft two-tone gradient in the sky only. Portrait composition 36:65, one clear readable silhouette, generous empty space in the middle, nothing important within 6% of the edges (the tile is cropped). No people, no faces, no text, no letters, no numbers, no frame, no border, no panel, no shadow, no glow, no 3D, no texture, no noise. Portrait 1080x1950.

### 3.3 menu — боковое меню (840×576)

> Wide night landscape for the side menu: low hill line at the bottom, the cat's tiny silhouette on the left third, four meteor trails across the sky on the right, purple-blue gradient sky. Flat vector, 4 colours, thin darker outline, lots of calm empty space on the LEFT (logo goes there). No text, no people, no frame, no shadow. Landscape 840x576.

### 3.4 share — экран «Поделиться» (984×576)

> Slightly different wide cut of the same night: the hill with the cat centred low, three meteors and a crescent moon in the sky, star dots. Flat vector, 4 colours, thin darker outline, calm composition. No text, no people, no shadow. Landscape 984x576.

### 3.5 new — экран новой записи (960×1920)

> Tall night scene: the hill and the cat at the very bottom (below 70% of the frame there is a soft navy gradient #272A72 → #070A51 with only a few small stars), so the upper area stays clean for the editor UI. Flat vector, 4 colours, thin darker outline, one soft gradient. No text, no people, no frame, no shadow. Portrait 960x1920.

---

## 4. Как отдавать на генерацию (технические заметки)

- Модели: **IMA AI** (`doubao-seedream-4.5`, 5–6 pts за картинку) или **Neta** (`npx -y @talesofai/neta-skills@latest make_image`). Промпты — англоязычные, стиль-ядро копировать целиком.
- Порядок работ: сначала **пробный main** одной темы → скриншот Алексею → «ок» → остальные роли и все 31 тема. Так уже принято на warmcorner.
- На каждую тему сохранять исходник и результат в `media/work/<key>/` (`raw/`, `final/`) + контакт-лист.
- После генерации: 1080×1080 → `resize` до нужного размера, WebP q85, синк `webapp/assets/content/skins/<группа>/` → `android/assets/...`, проверить в приложении (лента, меню, плитка) и что нет 404.
- **Правило картинок Алексея (26.09):** никогда не растягивать — пропорции сохранять, вписывать целиком.

---

## ⚠️ ПРАВКА АЛЕКСЕЯ 03.10.2026: фон темы — НЕ квадрат

Алексей (дважды): «делать **не квадратный** бг, а **в половину по высоте меньше**, и чтобы **карточки записей чуть на него накладывались**».

**Что это меняет:**
1. **main (фон хедера ленты) — генерировать широким, 16:9** (например 1440×810 или 2752×1536), а НЕ 1080×1080. Тогда в приложении герой встаёт полосой ≈ половина ширины по высоте (при ширине экрана 412 px высота ≈ 232 px), и по бокам нет «полей» — картинка идёт во всю ширину.
2. Композиция под 16:9: главный объект — в **нижней трети**, пустое место — в середине и верхней трети (там UI), горизонт — примерно посередине.
3. **tile (превью 36:65) — остаётся вертикальным** 709×1280, как и было.
4. В приложении за это отвечают: `--content-cover-ratio` (высота героя = пропорция картинки) и `--feed-cover-overlap` (наложение карточек). Пропорции картинки НЕ растягиваем и НЕ обрезаем — поэтому «половина высоты» достигается именно широким форматом генерации, а не кропом.
5. **Проверять генерации на вотермарки** (в присланных картинках был знак «Dola AI» в правом нижнем углу — зачищен).
