# Контракт backend для спринта 1

Префикс маршрутов `/api/v1`. Маршруты авторизации и сессий без префикса доступны как псевдонимы. JSON использует camelCase.

| Метод и путь после префикса | Запрос | Ответ |
| --- | --- | --- |
| POST /auth/register | `{"displayName":"Host","email":"host@example.com","password":"demo-pass-123"}` | 200, `id, displayName, email` |
| POST /auth/login | `{"email":"host@example.com","password":"demo-pass-123"}` | 200, `tokenType, accessToken, expiresIn, refreshToken` |
| GET /auth/me | Bearer-токен | 200, профиль |
| POST /sessions | `{"name":"Спринт 1"}` | 201, сессия и заголовок Location |
| GET /sessions/{id} | — | 200, `id, name, hostName, ownerId, status, createdAt, updatedAt` |
| POST /sessions/{id}/csv/preview | multipart, ровно один файл в поле `file` | 200, `previewId, columns: [{index,name}], totalRows` |
| PUT /sessions/{id}/csv/preview | `previewId, mapping` | 200, `previewId, totalRows, validTasks, invalidRows, tasks, warning` |
| DELETE /sessions/{id}/csv/preview/{previewId} | — | 204 |
| POST /sessions/{id}/csv/import | `{"previewId":"<UUID>"}` | 201, `importedCount`. Повтор даёт 200 с `alreadyImported: true` |
| GET /sessions/{id}/tasks | — | 200, `tasks` по возрастанию `position`, до импорта список пуст |
| POST /sessions/{id}/start | — | 200, сессия `IN_PROGRESS` |
| GET /sessions/{id}/tasks/current | — | 200, `task, progress: {current,total}, storyPointScale` |
| POST /sessions/{id}/tasks/{taskId}/estimate | `{"storyPoints":0.5}` | 200, `task, nextTaskId, hasNextTask` |
| POST /sessions/{id}/complete | — | 200, сессия `COMPLETED` |
| GET /sessions/{id}/summary | — | 200, `sessionId, sessionName, status, totalTasks, estimatedTasks, totalStoryPoints, agreement, averageVotingTime, tasks` |

Защищённые запросы передают `Authorization: Bearer <accessToken>`. Используется непрозрачный токен ASP.NET Core со стандартным сроком действия в один час. По истечении срока выполните вход повторно. Поле `refreshToken` выдаёт встроенный обработчик, но маршрутов обновления токена и выхода в этом API нет. Для сохранения входа после перезапуска настройте постоянное защищённое хранилище ключей Data Protection. У реплик одного окружения должны быть общие ключи и имя приложения. Регистрация и вход делят лимит 20 запросов в минуту на IP одного процесса.

Создатель автоматически становится владельцем сессии, имя ведущего берётся из профиля. Все операции с сессией проверяют владельца. Чтение не меняет статус. Последовательность `CREATED → TASKS_IMPORTED → IN_PROGRESS → COMPLETED` управляется подтверждением импорта, стартом и явным завершением после оценки всей очереди. Текущая задача — первая без итогового SP. Допустимы `0, 0.5, 1, 2, 3, 5, 8, 13, 20, 40, 100`. Повтор той же оценки возвращает сохранённый результат. Для одиночного режима `agreement` и `averageVotingTime` равны `null`.

Пример разметки после загрузки файла. Индексы начинаются с нуля и однозначны даже при пустых или одинаковых заголовках.

```json
{
  "previewId": "abf4adfc-dd75-4bc8-bf53-eaf687ac5f6a",
  "mapping": [
    {"columnIndex": 0, "role": "TASK_ID"},
    {"columnIndex": 1, "role": "TITLE"},
    {"columnIndex": 2, "role": "FINAL_SP_TARGET"},
    {"columnIndex": 3, "role": "ATTRIBUTE", "attributeName": "Компонент"}
  ]
}
```

Остальные роли: `DESCRIPTION`, `YOUTRACK_URL`, `PRIORITY`, `NOTES`, `TAGS`. Ссылки принимаются с HTTP(S), теги разделяются точкой с запятой. CSV использует UTF-8 с необязательным BOM, запятые и стандартные двойные кавычки. `Csv:MaxBytes` и `Csv:MaxTasks` позволяют изменить инженерные значения по умолчанию (2 МиБ и 200 задач). Старые SP игнорируются. При отсутствии целевой колонки пользователь добавляет её в CSV вручную. Предпросмотр возвращает `rowNumber, isValid, errors` для каждой строки. Отмена удаляет черновик. Новая загрузка заменяет предыдущий черновик. При подтверждении сохраняются все корректные строки. После успешного импорта второй файл для той же сессии блокируется.

Ошибки API имеют вид `{"code":"TASK_NOT_CURRENT","message":"Подтвердите текущую задачу перед переходом к следующей."}`. 400 означает некорректные данные, 401 — необходим вход, 403 — недостаточно прав, 404 — ресурс отсутствует, 409 — конфликт состояния, 413 — превышен размер, 415 — неверное расширение файла, 429 — превышен лимит запросов. Ошибка отдельной строки не делает весь предпросмотр ошибочным. Например, пустому заголовку соответствует `{"field":"title","message":"Заголовок должен содержать от 1 до 500 символов."}`.

## Архитектура и хранение

Маршруты сгруппированы в `Features/Auth`, `Sessions`, `Import` и `Estimation`. `SessionAccess` проверяет владельца, `CsvParser` разбирает файл, `CsvValidator` сопоставляет и проверяет строки, `AppDbContext` задаёт модель PostgreSQL. Ошибки преобразуются в HTTP-ответы на границе приложения.

| Таблица | Данные и ограничения |
| --- | --- |
| Users | UUID, профиль, хеш пароля, уникальный нормализованный email |
| Sessions | UUID, владелец, имя ведущего, статус и даты. Nullable ownerId сохраняет совместимость со старыми записями |
| CsvImports | Одна запись на сессию. ID предпросмотра, заголовки, строки, разметка и признак подтверждения |
| Tasks | UUID, сессия, внешний ID, позиция, поля задачи и итоговый SP. Уникальны внешний ID и позиция внутри сессии |

Импорт сохраняет очередь, разметку и статус одной транзакцией. Запись в рамках сессии берёт блокировку строки сессии, чтобы параллельные подтверждения не создавали дубликаты и не перезаписывали результат. Исходные значения хранятся для будущего экспорта. Состояние восстанавливается по UUID сессии из PostgreSQL. Границы модулей позволяют добавить роли участников и раунды независимо от парсинга CSV.

По сравнению со старыми черновиками API роли колонок назначаются вручную, старые SP не проверяются, подтверждаются все валидные строки, начало и конец оценки выделены в команды. Участники, серверная пауза, специальные итоговые значения и экспорт остаются за пределами этого backend.

| Требование | Проверка |
| --- | --- |
| PRE-01 · CSV и ошибки строк | CsvFixtureTests, CsvImportTests, ImportBoundaryTests |
| PRE-02/03 · модель, API и хранение | Контракт выше, миграции, RecoveryTests |
| PRE-04 · Git-процесс | Локальные коммиты. Проверка PR и настроек защиты веток остаётся командным этапом |
| PRE-05 · исторические задачи | Прототип и отчёт в `Research/PRE-05`. Реальная выгрузка и принятие аналитиком ещё нужны |
| PRE-06 · проверки | xUnit с PostgreSQL и чистой БД для каждого класса, порядок запуска в README тестов |
| S1-01 · вход и статус владельца | AuthenticationTests, RegistrationTests, RequestPolicyTests |
| S1-02 · предпросмотр и импорт | CsvImportTests, ImportBoundaryTests |
| S1-03–06 · очередь, оценка, результаты | EstimationTests |
| S1-07 · восстановление | RecoveryTests, EstimationTests |
| S1-08 · будущие области интерфейса | Задача интерфейса |
