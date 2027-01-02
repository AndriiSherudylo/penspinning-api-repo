# Penspinning Generator API

Бекенд-сервіс для каталогізації трюків з пенспінінгу, створення комбінацій і ведення профілів користувачів із відстеженням прогресу навчання.

## Поточний стан

Проєкт використовує файлову SQLite для користувачів, трюків, прогресу й комбінацій. Реалізовано CRUD-подібні сценарії та генерацію сумісних за слотами ланцюжків.

API також має `GET /`, який повертає `Hello World!`, і `GET /version`, який повертає короткий хеш поточного Git-коміту.

## Основні маршрути

| Метод і маршрут | Призначення |
| --- | --- |
| `POST /users`, `GET /users/:userId`, `PATCH /users/:userId`, `DELETE /users/:userId`, `GET /users/:userId/exists` | Повний CRUD користувачів і перевірка існування |
| `POST /tricks`, `GET /tricks`, `GET /tricks/:trickId`, `PATCH /tricks/:trickId`, `DELETE /tricks/:trickId` | Повний CRUD каталогу трюків |
| `POST /users/:userId/tricks`, `GET /users/:userId/tricks`, `GET/PATCH/DELETE /users/:userId/tricks/:trickId` | Вкладений CRUD прогресу користувача за трюком |
| `GET/PATCH/DELETE /users/:userId/user-tricks/:userTrickId` | Читання, оновлення й видалення прогресу з перевіркою належності користувачу |
| `POST /tricks/:trickId/progress`, `PATCH /tricks/progress/:userTrickId`, `PATCH /tricks/progress`, `GET /tricks/users/:userId/progress` | Додаткові маршрути для сумісності |
| `POST /combos`, `GET /combos`, `GET /combos/:comboId`, `DELETE /combos/:comboId`, `POST /combos/:comboId/steps`, `PATCH /combos/:comboId/steps/:comboTrickId` | Керування комбінаціями та їхніми кроками; окреме видалення кроку не підтримується |
| `POST /combo-generator` | Генерація ланцюжка або його збереження як комбінації |

## Технології

- Node.js та TypeScript
- NestJS
- SQLite через вбудований `node:sqlite`
- Vitest для тестів
- Biome для лінтингу й форматування

## Вимоги

- Node.js 24 або новіший
- npm

## Швидкий старт

У корені репозиторію встановіть залежності та запустіть сервер розробки:

```sh
npm ci
npm run start:dev
```

За замовчуванням сервер слухає порт `3000`. Порт можна змінити змінною середовища `PORT`.

База даних за замовчуванням зберігається у файлі `penspinning.sqlite` у робочому каталозі. Змінна середовища `SQLITE_PATH` задає інший шлях, наприклад для ізольованого локального запуску або тесту. Батьківський каталог має існувати; якщо файл недоступний або схема несумісна, запуск завершується помилкою. SQLite не потребує окремого сервера чи мережевого порту.

Приклад ізольованого запуску в PowerShell:

```powershell
$env:SQLITE_PATH = '.\local.sqlite'
npm run start:dev
```

Під час першого створення схеми додаються демонстраційні користувачі, трюки та комбінація. При наступних запусках дані зберігаються і не відновлюються автоматично. Видалення трюку, який використовується в комбінації, відхиляється з `409 Conflict`; для інших трюків пов'язані записи прогресу видаляються разом із трюком.

`POST /combos` підтримує необов'язковий заголовок `Idempotency-Key`. Повторний запит із тим самим ключем і тілом повертає збережену відповідь; повторне використання ключа з іншим тілом повертає `409 Conflict`.

Перевірте тестовий маршрут:

```sh
curl http://localhost:3000/
curl http://localhost:3000/version
```

Очікувана відповідь першого запиту: `Hello World!`. Другий запит повертає короткий SHA поточного коміту, наприклад `1a2b3c4`.

## Команди розробки

| Команда | Призначення |
| --- | --- |
| `npm run start:dev` | Запуск у режимі розробки з автоматичним перезапуском |
| `npm run start:debug` | Запуск у режимі налагодження |
| `npm run typecheck` | Перевірка типів TypeScript без генерації файлів |
| `npm run lint` | Перевірка коду Biome |
| `npm run format` | Автоматичне форматування `src/` і `test/` |
| `npm run format:check` | Перевірка форматування без змін файлів |
| `npm run check` | Перевірка типів і lint |
| `npm test` | Запуск unit-тестів |
| `npm run test:e2e` | Запуск e2e-тестів; на початку виводиться SHA з `GET /version` |
| `npm run build` | Збірка NestJS-застосунку |
| `npm run start:prod` | Запуск зібраного застосунку |

Production-запуск виконуйте після `npm run build`.

## Makefile

Для перевірок і збірки також доступні цілі Makefile:

| Команда | Призначення |
| --- | --- |
| `make lint` | Перевірка коду Biome |
| `make format-check` | Перевірка форматування без змін файлів |
| `make check` | Перевірка лінтера та форматера |
| `make build` | Збірка NestJS-застосунку |
| `make version` | Виведення короткого SHA поточного Git-коміту |

Команда `make check` є ціллю за замовчуванням і послідовно запускає лінтер і перевірку форматера.

## Документація

- [Архітектура застосунку](./docs/ARCHITECTURE.md)
- [ADR 0001: Моноліт](./docs/adr/0001-monolith.md)
- [ADR 0002: Node.js](./docs/adr/0002-nodejs.md)
- [ADR 0003: NestJS, Fastify та Express](./docs/adr/0003-nestjs.md)
- [ADR 0004: Перевірка типів TypeScript](./docs/adr/0004-tsc.md)
- [ADR 0005: Лінтер і форматер](./docs/adr/0005-linter-formatter.md)
- [ADR 0006: Організація коду](./docs/adr/0006-code-organization.md)
- [ADR 0007: Системи керування базами даних](./docs/adr/0007-database.md)