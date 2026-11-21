# Интеграционные тесты

Из каталога `backend`, при запущенном Docker Desktop:

```powershell
docker compose -p planning-poker-tests -f compose.test.yaml up -d
docker compose -p planning-poker-tests -f compose.test.yaml exec postgres-test pg_isready -U planning_poker_test -d planning_poker_test
dotnet test
```

Тестовый PostgreSQL использует порт 5434. Параметры подключения находятся
в `appsettings.Testing.json`; пароль предназначен только для локального контейнера.
При изменении параметров контейнера обновите этот файл.

`TestApiFactory` создаёт БД с уникальным именем `planning_poker_test_<guid>`,
применяет миграции API и удаляет эту БД после завершения тестового класса.
Так повторные запуски не зависят от старых данных. Новые классы тестов могут
использовать `IClassFixture<TestApiFactory>`. Каждый класс получит свою БД.
При аварийном завершении процесса тестовая БД может остаться в контейнере.

Health-тест запускается без подключения к PostgreSQL:

```powershell
dotnet test --filter FullyQualifiedName~HealthTests
```

Остановка тестового контейнера:

```powershell
docker compose -p planning-poker-tests -f compose.test.yaml stop
```

Покрыты успешная регистрация, нормализация имени и email, проверка хеша пароля,
публичный состав ответа, повторный email и пустые обязательные поля.
Параллельные запросы регистрации одного email пока не покрыты.
