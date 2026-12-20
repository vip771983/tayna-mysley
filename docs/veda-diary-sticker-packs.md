# Стикер-паки Veda Diary (MindLog) — идеи и промпты для генерации

_27.09.2026 · по запросу Алексея: «создай идею стикер-паков на разные темы… штук 10 по 30–50 стикеров… подробные промпты для каждого пака и для каждой картинки: размер, что должно быть изображено… размер одного пака не должен превышать 500 КБ»._

Идеи взяты из их приложения (`config_sticker.json`, 46 паков: basic01/85, love/37, halloween/37, school/35, animal02/28, painting/26, emotion/25, plants/25, women/25, summerchill/25 …). У нас картинок стикеров нет вообще — рисуем свои.

---

## 0. ОБЩИЕ ПРАВИЛА (действуют для ВСЕХ промптов ниже — в строках не дублируются)

**Формат и бюджет**
- Канва: **256×256 px** (запас — до 280×280). Поле 12 px по кругу, объект по центру.
- **ОДИН КРУГ / ОДИН УРОВЕНЬ (Алексей 28.09.2026, 2-я итерация: «все смайлы находятся на разном уровне и имеют разный размер круга, привели в соответствие»):** у всех стикеров пака круг (голова/лицо) — **ОДНОГО диаметра** и на **ОДНОМ уровне**: диаметр круга = **60 % стороны канвы** (154 px при 256 px / 615 px при 1024 px), центр круга — ровно в центре квадрата стикера. Дополнительные элементы (руки, слёзы, искры, пузыри, пар, «Z», знаки вопроса) — внутри стикера, в запасе ~6 % от края, ничего не обрезано. Формулировка для промпта: *«every sticker of the pack shows the same round face at exactly the same size and the same position — the head circle has the same diameter (60 % of the sticker side) and its centre is at the centre of the square; all extra elements stay inside the sticker with a small margin»*. Доводка после генерации: `python3 scripts/sticker-align.py --dir <папка пака> [--from <источник>]` — считает крупнейшую компоненту (голова), гасит крапинки в альфе, ставит общий диаметр круга и центр круга в центр канвы, проверяет, что ничего не обрезано (пропорции не растягиваются).
- **Холст генерации — ПРЯМОУГОЛЬНЫЙ, выше квадрата** (например 1024×1160 = квадрат 1024 + запас 136 px снизу, ~13 %). Причина: снизу ложится **водяной знак генератора** (Dola и пр.) — его срезаем, и только тогда кадр становится ровным **квадратом**. Нижнюю полосу держим пустой (без значимых деталей). Если генератор умеет только 1:1 — оставляем нижние ~12 % пустыми и после среза низа обрезаем по бокам до квадрата.
- Файл: **WebP, lossy q78–82, с альфой** (прозрачный фон), метод 6. PNG — только как исходник.
- **ФОН ДЛЯ ГЕНЕРАЦИИ (Алексей 28.09.2026 — «пропиши, на каком фоне нужны стикеры, и учти все нюансы»):** просим **однотонный матовый чисто БЕЛЫЙ фон `#FFFFFF`** — одинаковый в четырёх углах и по всему периметру. Запрещено: градиент, виньетка, текстура/бумага, **тень и контактная тень, отражение, свечение, ореол, цветовой ореол вокруг объекта, полупрозрачные пиксели по краю**. Фон не должен совпадать с палитрой пака (никакого крема/бежевого/терракоты) — иначе контур нечитаем. Объект — с запасом ≥ 10 % от каждого края канвы (не касается границ). По такому фону вырезка идёт автоматически заливкой от краёв (`scripts/sticker-cutout.py`): белые/кремовые части самого предмета сохраняются, потому что тёмная обводка не пускает заливку внутрь.
- **Бюджет пака: ≤ 500 КБ.** При 40 стикерах это ≤ 12,5 КБ на стикер, при 44 — ≤ 11,4 КБ. Практика: 256×256 с плоской заливкой и обводкой даёт 6–10 КБ → укладываемся с запасом ×1,5.
- Если пак не влезает: сначала снижаем q до 72, потом канву до 224×224, только затем режем число стикеров (не наоборот).

**Стиль (единый для пака)**
- Flat vector / sticker style, 2–3 тона на объект + 1 акцент, **обводка 6 px** тёмным цветом палитры (читаемость на светлом и тёмном фоне).
- Заливки плоские, максимум один мягкий градиент; **без шума, без текстур, без фотореализма, без мелких деталей** (они не выживают при 256 px и раздувают вес).
- Одна мягкая тень снизу (opacity ≤ 12%) — максимум; лучше без неё.
- **Никакого текста** на стикерах (буквы раздувают вес и ломают локализацию). Исключение — паки с цифрами/символами, там текст ставится как простые гео-формы.

**Композиция**
- Один объект или простая связка (≤ 3 элементов), силуэт читается в 64 px.
- Кадр: круг головы/объекта одного диаметра (60 % канвы) и в центре у всех стикеров пака, дополнительные элементы — внутри стикера с запасом (глаз не прыгает).
- Перспектива: у пака одна (либо плоская фронтальная, либо лёгкий 3/4). Не смешивать.

**Именование и структура**
- `assets/stickers/<packId>/<packId>_001.webp` … (как у них: `sticker_basic01_001`).
- Обложка пака = `_001` (у них `packCover` — это первый стикер).
- В каталоге пака: `packId`, `packLabel`, `stickers: ["001", …]`, `packSize` (реальный вес, считается скриптом), `premium` (true/false).

**Палитра**
- **Палитра — РАЗНООБРАЗНАЯ (правка Алексея 28.09.2026: «почему преобладает терракотовый — убери его, сделай цвета более разнообразными»):** терракота как база больше НЕ используется. Для каждого пака — свой набор 10–11 цветов, и **внутри пака цвет берётся по предмету** (кружка — мятная, плед — горчичный, подсвечник — сливовый…) — 2–3 оттенка + 1 акцент на предмет. Жёсткое правило раскладки: **ни один цвет не занимает больше трети пака**; тёплая группа (янтарь/горчица/коралл) — не больше трети, холодные (мятный/голубой/индиго/лаванда/шалфей) — не меньше трети. Обводка — нейтральный тёмный графит `#2E2A33`. Базовые цвета берём из палитр 46 тем (их `chPrimary`/`chBg`), но подбираем так, чтобы пак выглядел разноцветным, а не однотонным.

**Как проверяем**
1) `python3`-скрипт: сумма байтов пака ≤ 512000, каждый файл ≤ 16 КБ, размеры ровно 256×256, у всех альфа-канал непустой.
2) Визуально: 3 стикера на тёмном и на светлом фоне (обводка читается).
3) В приложении: вставка в запись, размеры в записи ~96 px (ретина 192).

---

## 1. `emotion` — «Базовые» (40 стикеров)

Идея из их `emotion` (25) + `faces` (24) + `badmood` (19). Палитра: жёлтый #FFC845 + тёплый крем #FFE8D6, акцент #EE4D80. Стиль: плоские «кругляшные» лица без тел, обводка 6 px #3A2A1A.

| № | файл | что изображено (RU) | EN-промпт (дополняется общими правилами) |
|---|---|---|---|
| 001 | emotion_001 | Улыбающееся лицо, глаза-дуги | "smiling round face, arc eyes, small blush, sticker" |
| 002 | emotion_002 | Смех со слезинкой | "laughing face with two tear drops, closed eyes" |
| 003 | emotion_003 | Лёгкая грусть, брови домиком | "slightly sad face, worried brows, one small tear" |
| 004 | emotion_004 | Плач, крупные слёзы | "crying face, big teardrops, quivering mouth" |
| 005 | emotion_005 | Злость, пар из ушей | "angry face, steam puffs at ears, furrowed brows" |
| 006 | emotion_006 | Удивление, глаза-кружки | "surprised face, wide circle eyes, open small mouth" |
| 007 | emotion_007 | Испуг, руки у щёк | "scared face, hands on cheeks, wavy mouth" |
| 008 | emotion_008 | Сон, «Z-z-z», закрытые глаза | "sleepy face with three Z letters as shapes, closed eyes" |
| 009 | emotion_009 | Задумчивость, взгляд вверх | "thinking face, eyes up, small question bubble" |
| 010 | emotion_010 | Любовь, глаза-сердечки | "in love face, heart-shaped eyes, blush" |
| 011 | emotion_011 | Поцелуй, сердечко-губы | "kissing face with small heart near lips" |
| 012 | emotion_012 | Подмигивание | "winking face, one eye closed, small smirk" |
| 013 | emotion_013 | Равнодушие, прямая линия рта | "neutral face, flat mouth, straight brows" |
| 014 | emotion_014 | Смущение, щёки красные | "blushing face, hands behind head, tiny sweat drop" |
| 015 | emotion_015 | Гордость, руки в боки | "proud face with hands on hips, chin up" |
| 016 | emotion_016 | Усталость, мешки под глазами | "tired face, half-closed eyes, small sigh cloud" |
| 017 | emotion_017 | Болезнь, градусник | "sick face with thermometer in mouth, pale" |
| 018 | emotion_018 | Голод, живот урчит | "hungry face with hand on belly, wavy lines" |
| 019 | emotion_019 | Скука, зевок | "bored face yawning, hand over mouth" |
| 020 | emotion_020 | Хитрость, прищур и ухмылка | "sly face, narrowed eyes, crooked smile" |
| 021 | emotion_021 | Сомнение, наклон головы | "doubtful face, tilted, raised brow, small wave" |
| 022 | emotion_022 | Облегчение, выдох | "relieved face, closed eyes, exhale swirl" |
| 023 | emotion_023 | Восторг, звёзды в глазах | "excited face with star eyes, open smile" |
| 024 | emotion_024 | Тревога, круговые линии | "anxious face with spiral eyes, wavy mouth" |
| 025 | emotion_025 | Обида, отвернулось | "offended face turned slightly away, pout" |
| 026 | emotion_026 | Скука-лёд, «холодный» взгляд | "cold face with small ice crystal, flat mouth" |
| 027 | emotion_027 | Благодарность, ладони вместе | "thankful face with hands together, soft smile" |
| 028 | emotion_028 | Упрямство, сжатый рот | "stubborn face, pressed lips, arms crossed" |
| 029 | emotion_029 | Растерянность, круги над головой | "confused face with two swirling circles above head" |
| 030 | emotion_030 | Радость до слёз | "joyful face, tears of joy, wide smile" |
| 031 | emotion_031 | Стеснение, спрятался за руками | "shy face peeking through fingers" |
| 032 | emotion_032 | Уют, закрытые глаза, плед | "cozy face wrapped in a small blanket, closed eyes" |
| 033 | emotion_033 | Вдохновение, лампочка | "inspired face with lightbulb shape above head" |
| 034 | emotion_034 | Разочарование, струйка | "disappointed face with small grey cloud above" |
| 035 | emotion_035 | Уверенность, палец вверх | "confident face with thumbs-up hand" |
| 036 | emotion_036 | Победа, руки вверх | "victory face with raised arms, sparkles" |
| 037 | emotion_037 | Смешанные чувства, маска улыбки | "mixed feelings face, half smile half flat" |
| 038 | emotion_038 | Терпение, песочные часы | "patient face with small hourglass shape" |
| 039 | emotion_039 | Дружелюбие, рукопожатие | "friendly face with waving hand" |
| 040 | emotion_040 | Спокойствие, листик рядом | "calm face with a single leaf shape, soft smile" |

**Оценка веса:** 40 × 8 КБ ≈ **320 КБ** ✅ (в бюджет 500 КБ с запасом).

---

## 2. `cozy_home` — «Уютный дом» (36 стикеров)

Идея из `kitchen` (21) + `plants` (25) + `hobbies` (20). Палитра: терракота #C85A22 + крем #FFE8D6, акцент зелёный #2E8B77. Стиль: плоские предметы интерьера, лёгкий 3/4.

| № | файл | что изображено (RU) | EN-промпт |
|---|---|---|---|
| 001 | cozy_001 | Чашка какао с паром | "mug of cocoa, marshmallows, two steam swirls" |
| 002 | cozy_002 | Плед и подушка | "folded knitted blanket with a soft pillow" |
| 003 | cozy_003 | Свеча в банке | "scented candle in a glass jar, small flame" |
| 004 | cozy_004 | Торшер | "floor lamp with warm conical light" |
| 005 | cozy_005 | Кресло-качалка | "small rocking chair, side view" |
| 006 | cozy_006 | Книга и закладка | "open book with a fabric bookmark" |
| 007 | cozy_007 | Носок и спицы | "knitted sock with two knitting needles" |
| 008 | cozy_008 | Кружка с печеньем | "cup with one cookie on a saucer" |
| 009 | cozy_009 | Грелка | "hot water bottle with a knitted cover" |
| 010 | cozy_010 | Монстера в горшке | "monstera plant in a terracotta pot" |
| 011 | cozy_011 | Кактус | "small cactus in a round pot" |
| 012 | cozy_012 | Лейка | "watering can with a thin spout" |
| 013 | cozy_013 | Суккулент-россыпь | "three tiny succulents in pebble pots" |
| 014 | cozy_014 | Окно с дождём | "window panes with rain drops and a plant" |
| 015 | cozy_015 | Плед-плетёнка на стуле | "woven throw draped on a chair" |
| 016 | cozy_016 | Проигрыватель пластинки | "record player with a vinyl disc" |
| 017 | cozy_017 | Чайник | "kettle with a small steam curl" |
| 018 | cozy_018 | Настольная лампа | "desk lamp with an angled shade" |
| 019 | cozy_019 | Тёплый свитер | "folded wool sweater" |
| 020 | cozy_020 | Корзина с клубками | "basket with three yarn balls" |
| 021 | cozy_021 | Комод | "small chest of drawers, two drawers" |
| 022 | cozy_022 | Рамка с фото-пейзажем | "picture frame with a simple mountain scene" |
| 023 | cozy_023 | Коврик | "round rug with concentric pattern" |
| 024 | cozy_024 | Какао-набор (чашка + ложка) | "mug with a spoon and cocoa powder swirl" |
| 025 | cozy_025 | Часы-ходики | "wall clock with a pendulum" |
| 026 | cozy_026 | Тапочки | "pair of slippers, side view" |
| 027 | cozy_027 | Укутаться в плед (силуэт) | "silhouette figure wrapped in a blanket" |
| 028 | cozy_028 | Кофе на подоконнике | "coffee cup on a windowsill with light" |
| 029 | cozy_029 | Термос | "thermos flask with a cup lid" |
| 030 | cozy_030 | Аромадиффузор | "reed diffuser bottle with sticks" |
| 031 | cozy_031 | Печенье-сердечко | "heart-shaped cookie, single bite mark" |
| 032 | cozy_032 | Медовый горшочек | "honey pot with a wooden dipper" |
| 033 | cozy_033 | Плед + кот (простая связка) | "blanket on sofa with a curled cat" |
| 034 | cozy_034 | Полка с банками | "shelf with three simple jars" |
| 035 | cozy_035 | Камин (силуэт) | "simple fireplace with three flame shapes" |
| 036 | cozy_036 | Настенный термометр | "round wall thermometer with a red tick" |

**Оценка веса:** 36 × 8 КБ ≈ **288 КБ** ✅

---

## 3. `animal_friends` — «Зверята» (40 стикеров)

Идея из `animal` (23) + `animal02` (28) + `bear` (16) + `seaanimal` (20). Палитра: тёплый песочный #E8B07A + крем #FFF1E0, акцент #2E8B77. Стиль: плоские зверята-чиби, фронтально.

| № | файл | что изображено (RU) | EN-промпт |
|---|---|---|---|
| 001 | animal_001 | Котёнок сидит | "chibi kitten sitting, tail curled" |
| 002 | animal_002 | Кот спит клубком | "sleeping cat curled into a ball" |
| 003 | animal_003 | Кот тянется | "cat stretching, back arched" |
| 004 | animal_004 | Кот с сердечком | "kitten holding a small heart shape" |
| 005 | animal_005 | Щенок сидит | "chibi puppy sitting, ears up" |
| 006 | animal_006 | Собака виляет хвостом | "happy dog wagging tail, motion arcs" |
| 007 | animal_007 | Такса | "dachshund side view, long body" |
| 008 | animal_008 | Лиса | "fox standing, fluffy tail, side view" |
| 009 | animal_009 | Заяц | "rabbit sitting, long ears" |
| 010 | animal_010 | Ёжик с яблоком | "hedgehog carrying an apple on its back" |
| 011 | animal_011 | Медвежонок | "small bear cub, front view" |
| 012 | animal_012 | Панда с бамбуком | "panda holding a bamboo stick" |
| 013 | animal_013 | Белка с орехом | "squirrel with an acorn, upright" |
| 014 | animal_014 | Оленёнок | "fawn with tiny antlers" |
| 015 | animal_015 | Пингвин | "small penguin standing" |
| 016 | animal_016 | Сова | "owl with round eyes, front view" |
| 017 | animal_017 | Ёж спит | "hedgehog sleeping, curled" |
| 018 | animal_018 | Кит | "simple whale silhouette with a water spout" |
| 019 | animal_019 | Дельфин прыгает | "dolphin jumping over a wave arc" |
| 020 | animal_020 | Черепаха | "turtle with a patterned shell, side view" |
| 021 | animal_021 | Осьминог | "octopus with six visible legs" |
| 022 | animal_022 | Морской котик | "seal lying on its belly" |
| 023 | animal_023 | Рыбка | "single fish, side view, one fin accent" |
| 024 | animal_024 | Краб | "crab with two claws raised" |
| 025 | animal_025 | Морской конёк | "seahorse with curled tail" |
| 026 | animal_026 | Улитка | "snail with spiral shell" |
| 027 | animal_027 | Божья коровка | "ladybug with three dots" |
| 028 | animal_028 | Пчела | "bee with two simple wings" |
| 029 | animal_029 | Бабочка | "butterfly with symmetrical wings" |
| 030 | animal_030 | Птица на ветке | "small bird on a twig" |
| 031 | animal_031 | Сова спит | "owl with closed eyes, small "z" shapes" |
| 032 | animal_032 | Кот в коробке | "cat peeking out of a box" |
| 033 | animal_033 | Лапки-сердечко | "two paws forming a heart shape" |
| 034 | animal_034 | Следы лап | "three paw prints in a row" |
| 035 | animal_035 | Кость | "single dog bone shape" |
| 036 | animal_036 | Клубок ниток | "ball of yarn with a loose thread" |
| 037 | animal_037 | Миска | "pet bowl with a small bone icon" |
| 038 | animal_038 | Перо | "single stylized feather" |
| 039 | animal_039 | Гнездо с яйцом | "small nest with one egg" |
| 040 | animal_040 | Зверята обнимаются | "two chibi animals hugging" |

**Оценка веса:** 40 × 8 КБ ≈ **320 КБ** ✅

---

## 4. `travel_sea` — «Путешествия и море» (40 стикеров)

Идея из `travel` (22) + `summerchill` (25) + `seaanimal`. Палитра: морской #4892E0 + песок #FFE8C7, акцент коралл #EE4D80. Стиль: плоские предметы + мини-пейзажи в круге.

| № | файл | что изображено (RU) | EN-промпт |
|---|---|---|---|
| 001 | travel_001 | Чемодан | "suitcase with two stickers, side view" |
| 002 | travel_002 | Паспорт и билет | "passport with a boarding pass sticking out" |
| 003 | travel_003 | Карта с маршрутом | "folded map with a dashed route line" |
| 004 | travel_004 | Компас | "compass with a red needle" |
| 005 | travel_005 | Фотоаппарат | "small camera with a lens ring" |
| 006 | travel_006 | Рюкзак | "backpack with two side pockets" |
| 007 | travel_007 | Спальник | "rolled sleeping bag with a strap" |
| 008 | travel_008 | Палатка | "triangle tent with a flap" |
| 009 | travel_009 | Костёр | "campfire with three flame shapes" |
| 010 | travel_010 | Кружка-термос | "travel mug with a handle" |
| 011 | travel_011 | Пляжный зонт | "beach umbrella, striped canopy" |
| 012 | travel_012 | Шезлонг | "sun lounger, side view" |
| 013 | travel_013 | Надувной круг | "swim ring with two stripes" |
| 014 | travel_014 | Маска для плавания | "diving mask with a snorkel" |
| 015 | travel_015 | Ласты | "pair of flippers, crossed" |
| 016 | travel_016 | Серферская доска | "surfboard standing upright" |
| 017 | travel_017 | Волна | "curled wave with foam crest" |
| 018 | travel_018 | Пальма | "palm tree with three fronds" |
| 019 | travel_019 | Ракушка | "single sea shell" |
| 020 | travel_020 | Морская звезда | "starfish with five arms" |
| 021 | travel_021 | Якорь | "anchor with a rope loop" |
| 022 | travel_022 | Маяк | "lighthouse with two light beams" |
| 023 | travel_023 | Лодка | "small sailboat on a wave" |
| 024 | travel_024 | Круизный лайнер (силуэт) | "simple cruise ship silhouette with two funnels" |
| 025 | travel_025 | Самолёт | "plane with a dotted trail" |
| 026 | travel_026 | Шарик-глобус | "globe with a stand, simple continents" |
| 027 | travel_027 | Мост | "small bridge over water, side view" |
| 028 | travel_028 | Горы | "two mountain peaks with a snow cap" |
| 029 | travel_029 | Водопад | "waterfall between two rocks" |
| 030 | travel_030 | Лесная тропа (мини-пейзаж) | "circular mini landscape with a path and trees" |
| 031 | travel_031 | Закат на море (мини-пейзаж) | "circular mini landscape, sun setting over sea" |
| 032 | travel_032 | Ночное небо (мини-пейзаж) | "circular mini landscape with stars and a tent" |
| 033 | travel_033 | Город (мини-пейзаж) | "circular mini landscape with three buildings" |
| 034 | travel_034 | Пляж (мини-пейзаж) | "circular mini landscape with umbrella and towel" |
| 035 | travel_035 | Остров | "tiny island with one palm and a ring of sand" |
| 036 | travel_036 | Билеты-сердечко | "two tickets forming a heart" |
| 037 | travel_037 | Крем от солнца | "suncream bottle with a sun icon" |
| 038 | travel_038 | Солнечные очки | "sunglasses, front view" |
| 039 | travel_039 | Мороженое | "ice cream cone with two scoops" |
| 040 | travel_040 | Вода в бутылке | "reusable bottle with a wave label" |

**Оценка веса:** 40 × 8 КБ ≈ **320 КБ** ✅

---

## 5. `nature_seasons` — «Природа и сезоны» (44 стикера)

Идея из `seasons` (20) + `spring` (20) + `summer` (23) + `winter` (21) + `flower` (20). Палитра: зелёный #2E8B77 + лёд #D3E3F7, акцент тёплый #FFB300. Стиль: плоские растения/листья/погода, фронтально.

| № | файл | что изображено (RU) | EN-промпт |
|---|---|---|---|
| 001 | nature_001 | Лист клёна | "maple leaf, single, autumn tone" |
| 002 | nature_002 | Дубовый лист | "oak leaf with a short stem" |
| 003 | nature_003 | Ветка сакуры | "cherry blossom twig with three flowers" |
| 004 | nature_004 | Тюльпан | "single tulip with two leaves" |
| 005 | nature_005 | Ромашка | "daisy with six petals" |
| 006 | nature_006 | Подсолнух | "sunflower with a dark center" |
| 007 | nature_007 | Роза | "rose with two leaves, side view" |
| 008 | nature_008 | Букет | "small bouquet of three flowers" |
| 009 | nature_009 | Горшок с цветком | "pot with one blooming flower" |
| 010 | nature_010 | Росток в земле | "sprout with two leaves in soil" |
| 011 | nature_011 | Лейка и капли | "watering can pouring three drops" |
| 012 | nature_012 | Трава | "tuft of grass, three blades" |
| 013 | nature_013 | Гриб | "mushroom with a spotted cap" |
| 014 | nature_014 | Жёлудь | "acorn with a cap" |
| 015 | nature_015 | Шишка | "pine cone, side view" |
| 016 | nature_016 | Каштан | "chestnut in a half-open shell" |
| 017 | nature_017 | Клевер | "four-leaf clover" |
| 018 | nature_018 | Одуванчик | "dandelion head with flying seeds" |
| 019 | nature_019 | Ландыш | "lily of the valley with two bells" |
| 020 | nature_020 | Лаванда | "lavender sprig with three buds" |
| 021 | nature_021 | Кактус с цветком | "cactus with one pink flower" |
| 022 | nature_022 | Плющ | "ivy vine with four leaves" |
| 023 | nature_023 | Солнце | "sun with short rays" |
| 024 | nature_024 | Луна и звёзды | "crescent moon with two stars" |
| 025 | nature_025 | Облако | "fluffy cloud, flat style" |
| 026 | nature_026 | Дождь | "cloud with three rain drops" |
| 027 | nature_027 | Гроза | "cloud with a zigzag lightning bolt" |
| 028 | nature_028 | Радуга | "rainbow with three arcs and a small cloud" |
| 029 | nature_029 | Снежинка | "six-point snowflake" |
| 030 | nature_030 | Снег | "cloud with three snowflakes" |
| 031 | nature_031 | Сосулька | "two icicles hanging from a ledge" |
| 032 | nature_032 | Ветер | "swirling wind lines with a leaf" |
| 033 | nature_033 | Туман | "two soft horizontal mist lines over a hill" |
| 034 | nature_034 | Ракушка и песок | "shell on a small sand mound" |
| 035 | nature_035 | Камешки | "three stacked pebbles" |
| 036 | nature_036 | Дерево весной | "tree with pink blossoms" |
| 037 | nature_037 | Дерево летом | "tree with full green crown" |
| 038 | nature_038 | Дерево осенью | "tree with orange and red leaves" |
| 039 | nature_039 | Дерево зимой | "bare tree with snow on branches" |
| 040 | nature_040 | Пень | "tree stump with two rings" |
| 041 | nature_041 | Ягоды | "three berries on a twig" |
| 042 | nature_042 | Яблоко на ветке | "apple hanging from a leafy twig" |
| 043 | nature_043 | Гнездо с птенцом | "nest with one open-beak chick" |
| 044 | nature_044 | Круговорот сезонов | "circular sticker with four season quarters" |

**Оценка веса:** 44 × 7,5 КБ ≈ **330 КБ** ✅

---

## 6. `space_dreams` — «Космос и мечты» (36 стикеров)

Идея из `space` (20) + `fantasy` (20) + `unicorn` (21). Палитра: индиго #4C40FF + ночь #0F2479, акцент розовый #FF6ACD. Стиль: плоские объекты, лёгкое свечение (один градиент).

| № | файл | что изображено (RU) | EN-промпт |
|---|---|---|---|
| 001 | space_001 | Планета с кольцом | "planet with a single ring" |
| 002 | space_002 | Луна с кратерами | "moon with three craters" |
| 003 | space_003 | Ракета | "rocket with two fins and a flame" |
| 004 | space_004 | НЛО | "flying saucer with a light beam" |
| 005 | space_005 | Космонавт | "astronaut floating, helmet with visor" |
| 006 | space_006 | Звезда | "five-point star with a small sparkle" |
| 007 | space_007 | Комета | "comet with a long tail" |
| 008 | space_008 | Созвездие | "four stars connected by lines" |
| 009 | space_009 | Телескоп | "telescope on a tripod" |
| 010 | space_010 | Спутник | "satellite with two solar panels" |
| 011 | space_011 | Млечный путь (мини) | "diagonal band of dots across the sticker" |
| 012 | space_012 | Чёрная дыра | "dark circle with a swirling ring" |
| 013 | space_013 | Единорог | "unicorn head, star horn" |
| 014 | space_014 | Крылья ангела | "single feather wing pair" |
| 015 | space_015 | Волшебная палочка | "wand with a star at the tip and sparkles" |
| 016 | space_016 | Зелье | "round bottle with a bubble" |
| 017 | space_017 | Кристалл | "single crystal shard with a facet" |
| 018 | space_018 | Заклинание (руны) | "three simple rune shapes in a row" |
| 019 | space_019 | Дракон (чиби) | "chibi dragon head with small wings" |
| 020 | space_020 | Замок | "small castle with two towers" |
| 021 | space_021 | Меч | "sword with a star pommel" |
| 022 | space_022 | Щит | "shield with a star emblem" |
| 023 | space_023 | Корона | "crown with three points" |
| 024 | space_024 | Свиток | "rolled scroll with a ribbon" |
| 025 | space_025 | Карта сокровищ | "map with an X mark and a dashed path" |
| 026 | space_026 | Фея | "tiny fairy with wings" |
| 027 | space_027 | Облако-мечта | "cloud with a small sleeping figure" |
| 028 | space_028 | Шар предсказаний | "crystal ball on a stand" |
| 029 | space_029 | Ключ | "ornate key with a round head" |
| 030 | space_030 | Звездопад | "three shooting stars diagonal" |
| 031 | space_031 | Ловец снов | "dreamcatcher with three feathers" |
| 032 | space_032 | Метеорит | "rock with two small craters and a tail" |
| 033 | space_033 | Инопланетянин | "friendly alien head, two antennae" |
| 034 | space_034 | Портал | "oval portal with a swirl inside" |
| 035 | space_035 | Ковёр-самолёт | "simple flying carpet with two tassels" |
| 036 | space_036 | Мечта-сердце | "heart with a small star inside" |

**Оценка веса:** 36 × 8 КБ ≈ **288 КБ** ✅

---

## 7. `holidays` — «Праздники» (44 стикера)

Идея из `christmas` (20) + `halloween` (37) + `birthday` (23) + `celebration` (20). Палитра: праздничный красный #DE4858 + золото #FFC845, акцент зелёный #2E8B77. Стиль: плоские предметы с лёгким блеском.

| № | файл | что изображено (RU) | EN-промпт |
|---|---|---|---|
| 001 | holiday_001 | Ёлка | "christmas tree with five ornaments" |
| 002 | holiday_002 | Ёлочный шар | "single bauble with a highlight" |
| 003 | holiday_003 | Гирлянда | "garland with five bulbs" |
| 004 | holiday_004 | Снеговик | "snowman with a scarf" |
| 005 | holiday_005 | Подарок | "gift box with a ribbon bow" |
| 006 | holiday_006 | Носок для подарков | "stocking with a candy cane" |
| 007 | holiday_007 | Колокольчик | "single bell with a bow" |
| 008 | holiday_008 | Пряничный человечек | "gingerbread man" |
| 009 | holiday_009 | Леденец | "candy cane with two stripes" |
| 010 | holiday_010 | Олень | "reindeer head with small antlers" |
| 011 | holiday_011 | Тыква | "carved pumpkin with a grin" |
| 012 | holiday_012 | Шляпа ведьмы | "witch hat with a buckle" |
| 013 | holiday_013 | Привидение | "friendly ghost with wavy hem" |
| 014 | holiday_014 | Летучая мышь | "bat with spread wings" |
| 015 | holiday_015 | Кот ведьмы | "black cat with arched back" |
| 016 | holiday_016 | Котёл | "cauldron with three bubbles" |
| 017 | holiday_017 | Паутина | "spider web with one spider" |
| 018 | holiday_018 | Свеча в тыкве | "candle inside a small pumpkin" |
| 019 | holiday_019 | Конфета-мешок | "candy bag with one candy out" |
| 020 | holiday_020 | Метла | "broom with a ribbon" |
| 021 | holiday_021 | Торт | "birthday cake with three candles" |
| 022 | holiday_022 | Кусок торта | "slice of cake on a plate" |
| 023 | holiday_023 | Шарик | "single party balloon on a string" |
| 024 | holiday_024 | Связка шаров | "three balloons tied together" |
| 025 | holiday_025 | Колпак | "party hat with dots" |
| 026 | holiday_026 | Хлопушка | "party popper with confetti" |
| 027 | holiday_027 | Свеча-цифра | "candle shaped as number one" |
| 028 | holiday_028 | Лента-серпантин | "two curled streamers" |
| 029 | holiday_029 | Конфетти | "five confetti pieces\" |
| 030 | holiday_030 | Медаль | "round medal with a ribbon" |
| 031 | holiday_031 | Кубок | "trophy cup with two handles" |
| 032 | holiday_032 | Флажок | "single bunting flag" |
| 033 | holiday_033 | Гирлянда-флажки | "three bunting flags on a string" |
| 034 | holiday_034 | Салют | "firework burst with sparkles" |
| 035 | holiday_035 | Бенгальский огонь | "sparkler with small sparks" |
| 036 | holiday_036 | Шампанское | "bottle with a popping cork" |
| 037 | holiday_037 | Бокал | "glass with bubbles" |
| 038 | holiday_038 | Торт-сердце | "heart-shaped cake with one candle" |
| 039 | holiday_039 | Кольцо-подарок | "ring box with a small heart" |
| 040 | holiday_040 | Открытка | "greeting card with a heart seal" |
| 041 | holiday_041 | Пасхальное яйцо | "egg with two stripes" |
| 042 | holiday_042 | Ветка вербы | "pussy willow twig with three buds" |
| 043 | holiday_043 | 8 марта (цветок+лента) | "tulip tied with a ribbon" |
| 044 | holiday_044 | Салют-сердце | "fireworks shaped as a heart" |

**Оценка веса:** 44 × 7,5 КБ ≈ **330 КБ** ✅

---

## 8. `health_sport` — «Здоровье и спорт» (34 стикера)

Идея из `behealthy` (20) + спорт/активности. Палитра: свежая зелень #4AC86D + небо #D9EEFF, акцент #FF723D. Стиль: плоские предметы, лёгкий 3/4.

| № | файл | что изображено (RU) | EN-промпт |
|---|---|---|---|
| 001 | health_001 | Бутылка воды | "water bottle with a wave mark" |
| 002 | health_002 | Кроссовок | "single sneaker, side view" |
| 003 | health_003 | Гантель | "dumbbell, side view" |
| 004 | health_004 | Коврик для йоги | "rolled yoga mat with a strap" |
| 005 | health_005 | Поза йоги (силуэт) | "simple seated yoga silhouette" |
| 006 | health_006 | Скакалка | "jump rope with two handles" |
| 007 | health_007 | Велосипед | "simple bicycle, side view" |
| 008 | health_008 | Бег (силуэт) | "running figure silhouette with motion lines" |
| 009 | health_009 | Плавание (круги) | "swim cap with goggles" |
| 010 | health_010 | Пульс | "heart with a heartbeat line" |
| 011 | health_011 | Шаги | "footprint pair with three small dots" |
| 012 | health_012 | Часы-таймер | "stopwatch with a button" |
| 013 | health_013 | Яблоко | "apple with a leaf" |
| 014 | health_014 | Салат-миска | "bowl with three leaf shapes" |
| 015 | health_015 | Авокадо | "avocado half with a pit" |
| 016 | health_016 | Орехи | "three nuts in a small circle" |
| 017 | health_017 | Ягоды в чашке | "cup with three berries" |
| 018 | health_018 | Зелёный смузи | "glass with a green drink and a straw" |
| 019 | health_019 | Витамины | "two pills and one capsule" |
| 020 | health_020 | Сон | "pillow with a crescent moon" |
| 021 | health_021 | Растяжка | "stretching figure silhouette" |
| 022 | health_022 | Дыхание | "lung shape with a soft swirl" |
| 023 | health_023 | Медитация | "seated figure with a circle behind" |
| 024 | health_024 | Термометр | "thermometer with a low tick" |
| 025 | health_025 | Пластырь | "adhesive bandage crossed" |
| 026 | health_026 | Аптечка | "first aid box with a cross" |
| 027 | health_027 | Солнце-прогулка | "sun with a walking shoe silhouette" |
| 028 | health_028 | Вода 8 стаканов | "three stacked glasses with water" |
| 029 | health_029 | Отказ от сахара | "sugar cube with a slash mark" |
| 030 | health_030 | Массажный ролик | "foam roller, side view" |
| 031 | health_031 | Растяжка ног | "leg stretch silhouette" |
| 032 | health_032 | Прогресс-график | "three rising bars" |
| 033 | health_033 | Цель-мишень | "target with an arrow" |
| 034 | health_034 | Зарядка | "figure raising both arms" |

**Оценка веса:** 34 × 8 КБ ≈ **272 КБ** ✅

---

## 9. `study_work` — «Учёба и работа» (40 стикеров)

Идея из `school` (35) + `retro` (20) + `pixel` (24). Палитра: чернильный #4C40FF + бумага #F4F1E8, акцент маркерный #FFB300. Стиль: плоские канцелярские предметы.

| № | файл | что изображено (RU) | EN-промпт |
|---|---|---|---|
| 001 | study_001 | Книга открытая | "open book with a bookmark" |
| 002 | study_002 | Стопка книг | "three stacked books" |
| 003 | study_003 | Тетрадь | "notebook with a spiral" |
| 004 | study_004 | Ручка | "pen at an angle" |
| 005 | study_005 | Карандаш | "pencil with an eraser" |
| 006 | study_006 | Ластик | "eraser with a paper corner" |
| 007 | study_007 | Линейка | "ruler with three ticks" |
| 008 | study_008 | Циркуль | "compass with an open leg" |
| 009 | study_009 | Клей | "glue stick with a cap" |
| 010 | study_010 | Ножницы | "scissors, open blades" |
| 011 | study_011 | Скотч | "tape roll with a strip" |
| 012 | study_012 | Кнопка-канцелярская | "push pin, side view" |
| 013 | study_013 | Скрепка | "single paperclip" |
| 014 | study_014 | Маркер-выделитель | "highlighter with a stripe" |
| 015 | study_015 | Рюкзак школьный | "school backpack with a pocket" |
| 016 | study_016 | Пенал | "pencil case with a zipper" |
| 017 | study_017 | Доска | "chalkboard with two chalk marks" |
| 018 | study_018 | Глобус | "globe with a stand" |
| 019 | study_019 | Микроскоп | "microscope, side view" |
| 020 | study_020 | Колба | "flask with a liquid level" |
| 021 | study_021 | Ноутбук | "laptop with a light screen" |
| 022 | study_022 | Клавиатура | "keyboard with three marked keys" |
| 023 | study_023 | Мышка | "computer mouse with a scroll wheel" |
| 024 | study_024 | Наушники | "over-ear headphones" |
| 025 | study_025 | Лампа-настольная | "desk lamp with an angled shade" |
| 026 | study_026 | Кружка с кофе | "mug with a steam curl" |
| 027 | study_027 | Стикер-заметка | "sticky note with a folded corner" |
| 028 | study_028 | Список дел | "notepad with three checkboxes" |
| 029 | study_029 | Галочка | "check mark in a circle" |
| 030 | study_030 | Диаграмма | "pie chart with three segments" |
| 031 | study_031 | Календарь | "calendar page with one marked day" |
| 032 | study_032 | Будильник | "alarm clock with two bells" |
| 033 | study_033 | Песочные часы | "hourglass with sand" |
| 034 | study_034 | Портфель | "briefcase, side view" |
| 035 | study_035 | Бейдж | "id badge on a lanyard" |
| 036 | study_036 | Печать/штамп | "stamp with a ribbon, side view" |
| 037 | study_037 | Пиксель-дискета | "floppy disk, pixel style" |
| 038 | study_038 | Пиксель-джойстик | "game controller, pixel style" |
| 039 | study_039 | Пиксель-сердце | "pixel heart shape" |
| 040 | study_040 | Ретро-телефон | "retro handset phone with a cord" |

**Оценка веса:** 40 × 8 КБ ≈ **320 КБ** ✅

---

## 10. `love_friends` — «Любовь и дружба» (40 стикеров)

Идея из `love` (37) + `romantic` (23) + `family` (22). Палитра: роза #EE4D80 + крем #FFE3EB, акцент золото #FFC845. Стиль: плоские сердечные предметы.

| № | файл | что изображено (RU) | EN-промпт |
|---|---|---|---|
| 001 | love_001 | Сердце | "single heart with a highlight" |
| 002 | love_002 | Два сердца | "two overlapping hearts" |
| 003 | love_003 | Сердце-стрела | "heart pierced by an arrow" |
| 004 | love_004 | Сердце из рук | "two hands forming a heart" |
| 005 | love_005 | Сердце-конверт | "envelope with a heart seal" |
| 006 | love_006 | Любовное письмо | "letter with a ribbon and heart" |
| 007 | love_007 | Купидон | "cupid with a small bow" |
| 008 | love_008 | Кольцо с сердцем | "ring with a heart gem" |
| 009 | love_009 | Ключ-сердце | "key with a heart bow" |
| 010 | love_010 | Замок-сердце | "padlock with a heart keyhole" |
| 011 | love_011 | Роза | "single rose with two leaves" |
| 012 | love_012 | Букет роз | "bouquet of three roses" |
| 013 | love_013 | Тюльпан-сердце | "tulip bent into a heart" |
| 014 | love_014 | Свеча-сердце | "candle with a heart flame" |
| 015 | love_015 | Торт-сердце | "small heart cake with one candle" |
| 016 | love_016 | Шоколад-сердце | "heart chocolate with a bite" |
| 017 | love_017 | Пара чашек | "two cups side by side" |
| 018 | love_018 | Пара теней | "two figures holding hands silhouette" |
| 019 | love_019 | Объятие | "two figures hugging silhouette" |
| 020 | love_020 | Поцелуй-сердце | "two faces meeting, heart above" |
| 021 | love_021 | Семья (3 силуэта) | "three figures of different heights" |
| 022 | love_022 | Мама и ребёнок | "adult and child holding hands" |
| 023 | love_023 | Дом-сердце | "small house with a heart window" |
| 024 | love_024 | Птицы-сердце | "two birds forming a heart" |
| 025 | love_025 | Лебеди | "two swans facing, necks form a heart" |
| 026 | love_026 | Пингвины | "two penguins side by side" |
| 027 | love_027 | Коты-сердце | "two cats, tails forming a heart" |
| 028 | love_028 | Мишка с сердцем | "bear holding a heart" |
| 029 | love_029 | Зайцы с сердцем | "two rabbits with a heart between" |
| 030 | love_030 | Рукопожатие | "two hands shaking" |
| 031 | love_031 | Дружеский хлопок | "two hands high-fiving with sparkles" |
| 032 | love_032 | Обещание (мизинец) | "two pinky fingers linked" |
| 033 | love_033 | Открытка «спасибо» | "card with a small bow" |
| 034 | love_034 | Подарок другу | "gift box with a heart tag" |
| 035 | love_035 | Спасибо-руки | "praying hands with a sparkle" |
| 036 | love_036 | Поддержка | "hand on a shoulder silhouette" |
| 037 | love_037 | Крепкое объятие-медведь | "bear hug, two bears" |
| 038 | love_038 | Семейное фото | "framed picture with three figures" |
| 039 | love_039 | Сердечный пазл | "two puzzle pieces forming a heart" |
| 040 | love_040 | Сердце с инициалами | "heart with two blank dots as initials" |

**Оценка веса:** 40 × 8 КБ ≈ **320 КБ** ✅

---

## ИТОГО по 10 пакам

| # | packId | Название (RU) | Стикеров | Оценка веса |
|---|---|---|---|---|
| 1 | `emotion` | Базовые | 40 | ~320 КБ |
| 2 | `cozy_home` | Уютный дом | 36 | ~288 КБ |
| 3 | `animal_friends` | Зверята | 40 | ~320 КБ |
| 4 | `travel_sea` | Путешествия и море | 40 | ~320 КБ |
| 5 | `nature_seasons` | Природа и сезоны | 44 | ~330 КБ |
| 6 | `space_dreams` | Космос и мечты | 36 | ~288 КБ |
| 7 | `holidays` | Праздники | 44 | ~330 КБ |
| 8 | `health_sport` | Здоровье и спорт | 34 | ~272 КБ |
| 9 | `study_work` | Учёба и работа | 40 | ~320 КБ |
| 10 | `love_friends` | Любовь и дружба | 40 | ~320 КБ |
| | **итого** | | **394** | **≈ 3,1 МБ** |

Каждый пак укладывается в лимит 500 КБ с запасом ×1,5 (при 256×256, WebP q80, плоские заливки + обводка).

### Как генерируем и укладываемся в бюджет

1. Генерация: один стикер — один запрос (общая база + строка из таблицы). Палитра — из пака, единая.
2. Пост-обработка (скрипт, без ручной работы): убрать фон → обрезать по объекту с полем 12 px → вписать в **256×256** (пропорции сохраняем, не растягиваем) → выровнять «один круг / один уровень» (`scripts/sticker-align.py`) → сохранить **WebP q80, alpha, method 6**.
3. Контроль бюджета пака (после сборки всех файлов):
   `sum(os.path.getsize(f) for f in files) <= 512000` и `max(size) <= 16384`;
   если превышает — q 72 → потом канва 224×224 → и только затем меньше стикеров.
4. Каталог: пишем `packId`, `packLabel`, `stickers: [...]`, `packSize` (реальный вес), `premium` — и кладём в `assets/stickers/<packId>/`.
5. В приложении уже есть механизм вставки (`insertSticker()` в `content-engine.js`) и экран «Магазин стикеров» — подменяем их каталог на наши паки (пункт 6 плана).

### Что уточнить у Алексея

- Оставляем ли 10 паков или режем/добавляем (у них 46 — можно потом расширить).
- Premium-разметка: какие паки «Свободный», какие «PRO».
- Нужна ли анимация (APNG/WebP-anim) — сильно дороже по весу, в 500 КБ не влезет при 40 стикерах.
