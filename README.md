# Penspinning Generator API

Бекенд-сервіс для каталогізації трюків з пенспінінгу, створення комбінацій і ведення профілів користувачів із відстеженням прогресу навчання.

## Поточний стан

Проєкт містить статичний прототип penspinning API без підключення до бази даних. Реалізовано CRUD-подібні сценарії користувачів, трюків і комбінацій, прогрес вивчення трюків та генерацію сумісних за слотами ланцюжків. Дані зберігаються лише в пам'яті процесу.

API також має `GET /`, який повертає `Hello World!`, і `GET /version`, який повертає короткий хеш поточного Git-коміту.

## Основні маршрути

| Метод і маршрут | Призначення |
| --- | --- |
| `POST /users`, `GET /users/:userId`, `PATCH /users/:userId`, `GET /users/:userId/exists` | Створення, перегляд, оновлення й перевірка користувачів |
| `POST /tricks`, `GET /tricks`, `GET /tricks/:trickId`, `DELETE /tricks/:trickId` | Ведення каталогу трюків |
| `POST /tricks/:trickId/progress`, `PATCH /tricks/progress/:userTrickId`, `GET /tricks/users/:userId/progress` | Створення й оновлення прогресу та перегляд прогресу користувача |
| `POST /combos`, `GET /combos`, `GET /combos/:comboId`, `DELETE /combos/:comboId` | Створення, перегляд і видалення комбінацій із кроками |
| `POST /combo-generator` | Генерація ланцюжка або його збереження як комбінації |

## Технології

- Node.js та TypeScript
- NestJS
- Vitest для тестів
- Biome для лінтингу й форматування

## Вимоги

- Node.js
- npm

## Швидкий старт

У корені репозиторію встановіть залежності та запустіть сервер розробки:

```sh
npm ci
npm run start:dev
```

За замовчуванням сервер слухає порт `3000`. Порт можна змінити змінною середовища `PORT`.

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
| `npm run test:e2e` | Запуск e2e-тестів |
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