# Planning Poker · Frontend

## Запуск

Нужны Node.js 24 и npm 11. Запустите [локальный backend и PostgreSQL](../backend/README.md). Эндпоинты `GET /health` и `GET /health/db` проверяют процесс API и соединение с базой.

```sh
cd frontend
npm ci
npm run dev
```

Откройте [T1 для сквозной проверки](http://localhost:5173/t1) или [главную страницу](http://localhost:5173).

| Переменная             | По умолчанию                   |
| ---------------------- | ------------------------------ |
| `VITE_API_BASE_URL`    | `http://localhost:5168/api/v1` |
| `VITE_HTTP_TIMEOUT_MS` | 15000 мс                       |
| `VITE_CSV_TIMEOUT_MS`  | 45000 мс                       |

Для другого окружения скопируйте `.env.example` в `.env.local`. Добавьте origin frontend в CORS backend. Переменные `VITE_*` попадают в браузер. При размещении используйте HTTPS и отдавайте `index.html` для маршрутов SPA.

## Маршруты

| URL                                | Доступ      | Действия                                                   |
| ---------------------------------- | ----------- | ---------------------------------------------------------- |
| `/`, `/login`, `/register`         | Публичный   | Лендинг, вход и регистрация                                |
| `/t1`, `/t1/login`, `/t1/register` | Публичный   | Техническая точка входа для проверок                       |
| `/sessions`                        | Host        | Список, фильтры, создание и восстановление попытки         |
| `/t1/sessions/:sessionId`          | Host        | Подготовка, история, приглашения, оценка, сводка и экспорт |
| `/join`, `/join/:inviteCode`       | Публичный   | Подключение участника по коду или ссылке                   |
| `/rooms/:sessionId`                | Participant | Лобби, оценивание, эталоны и завершённые итоги             |

Прежние хост-маршруты `/sessions/new` и `/sessions/:sessionId` сохраняют сценарий открытия сессии. Подмаршруты `estimate` и `summary` используют общие хуки комнаты и сводки. T1 размещён в `src/technical/`. [Контракты для экрана и примеры](docs/ui-contracts.md)

## Проверки

```sh
npm run typecheck
npm run lint
npm run format:check
npm test
npm run build
```

Для браузерной приёмки запустите API и frontend с отдельной базой, укажите адрес frontend в `POKER_T1_FRONTEND` и выполните `npm run test:e2e`. [Настройки прогона и CSV](docs/ui-contracts.md#запуск-t1)

`npm run preview` обслуживает `dist/` на порту 5173. Vitest запускается без backend.

Для сквозного теста используйте отдельную базу и работающий API. Укажите адрес Vite в переменной `POKER_T1_FRONTEND` и запустите `npm run test:e2e`. По умолчанию используется установленный Edge и адрес `http://localhost:5173`. Сценарий Playwright создаёт тестовые аккаунты и сессии в выбранном окружении. [CSV для приёмки](fixtures/acceptance/) · [Технический контракт API](../backend/MVP-API.md)
