# Технічна специфікація (spec.md): Penspinning Generator

CRUD для `User`, `Trick`, `Combo`, вкладені підресурси `UserTrick` / `ComboTrick` та генерація сумісних ланцюжків (`endSlot[i] == startSlot[i+1]`). Out of scope: складна перевірка сумісності й окреме видалення `ComboTrick` (видаляється лише разом із `Combo`).

## Модель даних і обмеження (5 таблиць, шар `entities`)
- `User` (`userId` PK, `name`) → `1:N` `UserTrick`.
- `Trick` (`trickId` PK, `name`, `startSlot`, `endSlot`) → `1:N` `UserTrick`, `1:N` `ComboTrick`. Slots enum: `[1, 2, 3, 4, 12, 13, 14, 23, 24, 34]`.
- `Combo` (`comboId` PK, `name`) → `1:N` `ComboTrick`.
- `ComboTrick` (`comboTrickId` PK, `comboId` FK, `trickId` FK, `position` `1..N`); `UNIQUE (comboId, position)`.
- `UserTrick` (`userTrickId` PK, `userId` FK, `trickId` FK, `status` `none|learning|landed|mastered`, default `none`); `UNIQUE (userId, trickId)`.

## Запити та контракти
- `Users` + `UserTrick`: CRUD для `User`; внутрішня перевірка `userId` для `Tricks`; створення `UserTrick` (`404` при відсутності `userId`/`trickId`, `409` при дублікаті); читання прогресу разом із `Trick` без N+1 (або за `trickId`/`userTrickId`); оновлення `status` і видалення за `userTrickId` або `(userId, trickId)` (`404`).
- `Tricks`: CRUD каталогу (`trickId`, `name`, `startSlot`, `endSlot`, список і деталі); залежність від `Users`.
- `Combos` + `ComboTrick`: атомарне створення `Combo` + пакетна вставка `ComboTrick` (`1..N`) після перевірки `trickId` через `Tricks`; опціональний `Idempotency-Key` у скоупі `POST:/combos` (повтор з тим самим ключем і хешем тіла повертає збережену відповідь без дубля; конкурентний повтор знімається записом/перечитуванням у тій самій транзакції); список/деталі з `Trick` за `position` ASC без N+1; видалення з кроками; додавання й оновлення кроку (`trickId`/`position`, `UNIQUE`).
- `ComboGenerator`: бере пул через `Tricks`, будує ланцюжок, за потреби зберігає через `Combos` у транзакції.

## Помилки
- `404` — неіснуючі сутності або чужий батько (`userTrickId` не `userId`, крок не `comboId`), без змін у БД.
- `400` — невалідні поля/`status`/слоти/кроки або неможливість зібрати ланцюжок потрібної довжини (без збереження часткового `Combo`).
- `409` — дублікат унікальної пари/`position`, конфлікт конкурентного запису або повторний `Idempotency-Key` з іншим тілом.
- `500` — збій БД/транзакції/таймаут; логується з `businessProcessId`, деталі реалізації приховані.

## Критерії прийняття
- Повторний `UserTrick` для `(userId, trickId)` → `409`, запис і `status` не змінено.
- Чужий батько для підресурсу → `404`, БД не змінено.
- Невалідний `Combo`, дубль `position` або неіснуючий `trickId` → помилка й відкат транзакції (`Combo` і `ComboTrick` не збережено).
- Повторний `POST /combos` з тим самим `Idempotency-Key` і тілом → той самий результат без нового `Combo`; той самий ключ з іншим тілом → `409`.
- Окреме видалення `ComboTrick` заборонено; кроки видаляються лише з `Combo`.
- Неможлива генерація заданої довжини → `400`, часткове комбо не зберігається.
- Збій/таймаут транзакції БД → `500` без витоку деталей, у логах є `businessProcessId`.