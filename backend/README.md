# Planning Poker · Backend

Спринт 1 поддерживает путь одного ведущего от регистрации до сохранённых итогов оценки. API работает на ASP.NET Core 10, данные хранятся в PostgreSQL 18 через EF Core 10.

## Локальный запуск в Docker

Запустите Docker Desktop в режиме Linux-контейнеров или Docker Engine с Compose. Из каталога `backend` выполните:

```sh
docker compose up --build -d
```

Compose поднимает два контейнера. API ждёт готовности PostgreSQL, применяет миграции и начинает принимать запросы на `http://localhost:5168`. .NET SDK на компьютере для этого способа запуска не нужен.

- `http://localhost:5168/health` проверяет API, а `http://localhost:5168/health/db` — подключение к базе.
- `docker compose logs -f api` показывает лог запуска и миграций.
- `docker compose down` останавливает контейнеры с сохранением базы и ключей API в томах Docker.

При необходимости создайте `backend/.env` и задайте `PLANNING_POKER_API_PORT` (по умолчанию `5168`), `PLANNING_POKER_DB_PORT` (`5433`) или `PLANNING_POKER_FRONTEND_ORIGIN` (`http://localhost:5173`). Оба порта доступны только с этого компьютера. Для новой локальной базы можно задать общий пароль контейнеров через `PLANNING_POKER_DB_PASSWORD`, используя буквы, цифры, дефисы и подчёркивания. У уже инициализированной базы PostgreSQL пароль нужно менять отдельно. `.env` игнорируется Git.

## Запуск API из Rider или .NET CLI

Установите .NET 10 SDK. Если контейнер API запущен, остановите его командой `docker compose stop api`, чтобы освободить порт `5168`. Запустите только базу. Команды для PowerShell:

```powershell
docker compose up -d postgres
docker compose exec postgres pg_isready -U planning_poker -d planning_poker
$env:ConnectionStrings__DefaultConnection = 'Host=127.0.0.1;Port=5433;Database=planning_poker;Username=planning_poker;Password=local_dev_password'
$env:Cors__AllowedOrigins__0 = 'http://localhost:5173'
dotnet tool restore
dotnet restore PlanningPoker.slnx
dotnet ef database update --project PlanningPoker.Api --startup-project PlanningPoker.Api
dotnet run --project PlanningPoker.Api --launch-profile http
```

Строка выше использует локальные значения по умолчанию. Если меняли порт или пароль PostgreSQL, укажите те же значения в строке подключения API.

Автоматические миграции при запуске включены только в локальном Compose. Для общего окружения передавайте строку подключения через хранилище секретов, используйте HTTPS, задайте разрешённые адреса в `Cors:AllowedOrigins` и применяйте миграции отдельно. Перед миграцией базы с ценными данными сделайте резервную копию и проверьте восстановление. Сессии из старой схемы сохраняются, но остаются без владельца и недоступны через API.

По умолчанию локальный API слушает `http://localhost:5168`. `GET /health` проверяет процесс, `GET /health/db` — доступность PostgreSQL. Если БД не отвечает, проверьте `docker compose ps`, порт и строку подключения. Если браузер блокирует запрос, проверьте совпадение схемы, хоста и порта в настройке CORS.

- [Контракт API и архитектура](API.md)
- [Запуск .NET-тестов](PlanningPoker.Api.IntegrationTests/README.md)
- [CSV-фикстуры](PlanningPoker.Api.IntegrationTests/Fixtures/README.md)
- [Исследование PRE-05](Research/PRE-05/README.md)
