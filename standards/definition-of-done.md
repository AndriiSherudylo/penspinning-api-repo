# definition of done

## Перевірка, збірка та запуск

- Перевірка типів і лінтинг проходять командою `npm run check` (`tsc --noEmit` і Biome).
- Форматування перевіряється командою `npm run format:check`; автоматично виправити його можна через `npm run format`.
- Тести проходять командою `npm test`; e2e-тести — `npm run test:e2e`.
- Git pre-commit hook запускає `npm run check` і `npm run format:check`; hook перевіряє код і не форматує файли автоматично.
- Git pre-push hook запускає `npm run test:e2e` як smoke-тест і `npm run build`; push блокується, якщо будь-яка команда завершується з помилкою.
- Проєкт успішно збирається командою `npm run build`.
- Для локальної розробки застосунок запускається командою `npm run start:dev`; production-запуск — `npm run start:prod` після збірки.

# Коміти
За стандартом Conventional Commits:
- формат: `тип(область): короткий опис`;
- типи: `feat`, `fix`, `docs`, `style`, `refactor`, `perf`, `test`, `build`, `ci`, `chore`, `revert`;
- короткий опис;
- з малої літери;
- в наказовій формі;
- без крапки в кінці;
- мова українська / англійська;
- якщо коміт створений за допомогою AI, він має мати у кінці повідомлення трейлер `Co-authored-by`.