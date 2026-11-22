# Planning Poker · Backend

Спринт 1 поддерживает путь одного ведущего от регистрации до сохранённых итогов оценки. API работает на ASP.NET Core 10, данные хранятся в PostgreSQL 18 через EF Core 10.

Из каталога `backend` установите .NET 10 SDK и запустите Docker. Команды для PowerShell:

```powershell
docker compose up -d
docker compose exec postgres pg_isready -U planning_poker -d planning_poker
$env:ConnectionStrings__DefaultConnection = 'Host=127.0.0.1;Port=5433;Database=planning_poker;Username=planning_poker;Password=local_dev_password'
$env:Cors__AllowedOrigins__0 = 'http://localhost:5173'
dotnet tool restore
dotnet restore PlanningPoker.slnx
dotnet ef database update --project PlanningPoker.Api --startup-project PlanningPoker.Api
dotnet run --project PlanningPoker.Api --launch-profile http
```

Строка выше предназначена для локального Compose. Для общего окружения передавайте строку подключения через хранилище секретов, используйте HTTPS и задайте разрешённые адреса в `Cors:AllowedOrigins`. По умолчанию разрешённых источников нет. До запуска новой версии применяйте миграции отдельно. Перед миграцией базы с ценными данными сделайте резервную копию и проверьте восстановление. Сессии из старой схемы сохраняются, но остаются без владельца и недоступны через API.

По умолчанию локальный API слушает `http://localhost:5168`. `GET /health` проверяет процесс, `GET /health/db` — доступность PostgreSQL. Если БД не отвечает, проверьте `docker compose ps`, порт и строку подключения. Если браузер блокирует запрос, проверьте совпадение схемы, хоста и порта в настройке CORS.

- [Контракт API и архитектура](API.md)
- [Запуск .NET-тестов](PlanningPoker.Api.IntegrationTests/README.md)
- [CSV-фикстуры](PlanningPoker.Api.IntegrationTests/Fixtures/README.md)
- [Исследование PRE-05](Research/PRE-05/README.md)
