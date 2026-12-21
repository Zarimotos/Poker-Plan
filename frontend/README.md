# Planning Poker · Frontend

## Запуск

Нужны Node.js 24 и npm 11. Запустите [backend и PostgreSQL](../backend/README.md). `GET /health` проверяет API, `GET /health/db` — соединение с базой.

```sh
cd frontend
npm ci
npm run dev
```

Откройте [главную страницу](http://localhost:5173). Ведущий выбирает «Вход ведущего». После входа доступен список сессий. Участник вводит код на главной или открывает ссылку приглашения.

| Переменная             | По умолчанию                   |
| ---------------------- | ------------------------------ |
| `VITE_API_BASE_URL`    | `http://localhost:5168/api/v1` |
| `VITE_HTTP_TIMEOUT_MS` | `15000` мс                     |
| `VITE_CSV_TIMEOUT_MS`  | `45000` мс                     |

Для другого окружения скопируйте `.env.example` в `.env.local`. Origin Vite должен совпадать с явно разрешённым origin API. При размещении используйте HTTPS и отдавайте `index.html` для маршрутов SPA.

## Карта маршрутов

| URL                                                           | Доступ               | Представление                                                                                                         |
| ------------------------------------------------------------- | -------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `/`                                                           | Все                  | Главная с входом ведущего и формой короткого кода                                                                     |
| `/login`, `/register`                                         | Host                 | Общие формы, сохраняющие допустимый `returnTo`                                                                        |
| `/sessions?status=active\|completed`                          | Host                 | Список сессий. Без параметра показываются все сессии                                                                  |
| `/sessions/new`                                               | Host                 | Создание и восстановление незавершённой попытки                                                                       |
| `/sessions/:sessionId`                                        | Host                 | Подготовка, CSV, история, приглашения и лобби. При активной или завершённой сессии переходит к соответствующему этапу |
| `/sessions/:sessionId/estimate`                               | Host                 | Открытие раунда, голосование, раскрытие и фиксация SP                                                                 |
| `/sessions/:sessionId/summary`                                | Host                 | Частичные или завершённые итоги. Доступны завершение после оценки всей очереди и экспорт после завершения             |
| `/join`, `/join/:inviteCode`                                  | Participant          | Проверка кода или ссылки, информация о комнате, имя и восстановление попытки                                          |
| `/rooms/:sessionId`                                           | Participant          | Лобби, голосование, обсуждение и итог по состоянию комнаты                                                            |
| `/t1`, `/t1/login`, `/t1/register`, `/t1/sessions/:sessionId` | По целевому маршруту | Совместимые ссылки с перенаправлением на обычные экраны                                                               |

Ссылки из списка переносят фильтр при открытии и возврате из сессии. «Диагностика комнаты» открывается по запросу на экране комнаты. [Контракты для компонентов](docs/ui-contracts.md)

## Проверки

```sh
npm run typecheck
npm run lint
npm test
npm run build
npm run format:check
```

Vitest запускается без API. `npm run preview` обслуживает `dist/` на порту 5173.

## Браузерная приёмка с отдельной базой

Playwright использует установленный Edge и адрес `http://localhost:5173`. Вариант ниже поднимает отдельный проект Docker Compose на альтернативных портах. Он подходит и тогда, когда обычное приложение уже работает.

1. В PowerShell из каталога `backend` выполните:

   ```powershell
   $env:PLANNING_POKER_API_PORT = '5268'
   $env:PLANNING_POKER_DB_PORT = '5533'
   $env:PLANNING_POKER_FRONTEND_ORIGIN = 'http://localhost:5175'
   docker compose -p poker-frontend-acceptance up -d --build
   Invoke-RestMethod http://localhost:5268/health/db
   ```

2. Из каталога `frontend` в отдельном терминале запустите Vite:

   ```powershell
   npm ci
   $env:VITE_API_BASE_URL = 'http://localhost:5268/api/v1'
   npm run dev -- --port 5175
   ```

3. В другом терминале из того же каталога запустите тесты:

   ```powershell
   $env:POKER_T1_FRONTEND = 'http://localhost:5175'
   npm run test:e2e
   ```

   Для установленного Chrome можно задать `$env:POKER_T1_BROWSER = 'chrome'`. Имена этих переменных сохранены для совместимости. Прогон создаёт тестовые аккаунты и сессии в выбранной базе. [CSV для приёмки](fixtures/acceptance/) · [Технический контракт API](../backend/MVP-API.md)

## FE-03

Для управляемых сессий нужен BE-03 (проверочная версия a12623d) с миграциями PostgreSQL. В лобби подтвердите разметку CSV или выберите «Начать без файла». Во втором случае добавьте первую задачу вручную. Ведущий открывает каждый раунд кнопкой. После последней оценки можно добавить задачу либо завершить сессию и скачать серверный CSV. Для истории используйте отдельное поле в блоке эталонов.

[UX-03 v3](https://www.figma.com/design/DPZE7AwlDobN5ezzclXE7h/?node-id=494-5074) · [Форма](https://www.figma.com/design/DPZE7AwlDobN5ezzclXE7h/?node-id=494-7003) · [Итоги](https://www.figma.com/design/DPZE7AwlDobN5ezzclXE7h/?node-id=494-6766) · [Эталоны](https://www.figma.com/design/DPZE7AwlDobN5ezzclXE7h/?node-id=494-8413)
