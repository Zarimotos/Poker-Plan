# Контракт backend Planning Poker

Префикс маршрутов `/api/v1`. Маршруты авторизации и сессий без префикса доступны как псевдонимы. JSON использует camelCase.

| Метод и путь после префикса | Запрос | Ответ |
| --- | --- | --- |
| POST /auth/register | `{"displayName":"Host","email":"host@example.com","password":"demo-pass-123"}` | 200, `id, displayName, email` |
| POST /auth/login | `{"email":"host@example.com","password":"demo-pass-123"}` | 200, `tokenType, accessToken, expiresIn, refreshToken` |
| GET /auth/me | Bearer-токен | 200, профиль |
| POST /sessions | `{"name":"Спринт 1"}` | 201, сессия и заголовок Location |
| GET /sessions/{id} | — | 200, `id, name, hostName, ownerId, status, createdAt, updatedAt` |
| POST /sessions/{id}/csv/preview | multipart, ровно один файл в поле `file` | 200, `previewId, columns: [{index,name}], totalRows` |
| PUT /sessions/{id}/csv/preview | `previewId, mapping` | 200, новый `previewId`, `totalRows, validTasks, invalidRows, tasks, warning` |
| DELETE /sessions/{id}/csv/preview/{previewId} | — | 204 |
| POST /sessions/{id}/csv/import | `{"previewId":"<UUID>"}` | 201, `importedCount`. Повтор даёт 200 с `alreadyImported: true` |
| GET /sessions/{id}/tasks | — | 200, `totalTasks` и `tasks` по возрастанию `position`. Также приходят status, revision, template, queue |
| POST /sessions/{id}/start | — | 200, сессия `IN_PROGRESS` |
| GET /sessions/{id}/tasks/current | — | 200, `revision, task, progress: {current,total}, storyPointScale` |
| POST /sessions/{id}/tasks/{taskId}/estimate | `{"storyPoints":0.5}` | 200, `revision, task, nextTaskId, hasNextTask` |
| POST /sessions/{id}/complete | — | 200, сессия `COMPLETED` |
| GET /sessions/{id}/summary | — | 200, `sessionId, sessionName, status, revision, queue, totalTasks, estimatedTasks, totalStoryPoints, agreement, averageVotingTime, tasks` |

Защищённые запросы передают `Authorization: Bearer <accessToken>`. Непрозрачный токен ASP.NET Core действует один час. Обновление пары токенов описано в [контрактах MVP](MVP-API.md). Для сохранения входа после перезапуска настройте постоянное защищённое хранилище ключей Data Protection. У реплик одного окружения должны быть общие ключи и имя приложения.

Для безопасного повтора `POST /sessions` клиент генерирует один `Idempotency-Key` на действие создания, например UUID. При сетевом сбое повторите запрос с тем же ключом и названием. Сервер вернёт `201`, тот же ID и тот же `Location`. Ключ действует в рамках владельца и хранится вместе с сессией. Повтор с другим названием даёт `409 IDEMPOTENCY_KEY_REUSED`. Пробелы по краям названия игнорируются. Допустим один ключ длиной 1–128 из букв ASCII, цифр, дефиса, подчёркивания или точки. Запрос без заголовка создаёт новую сессию при каждом вызове.

Создатель автоматически становится владельцем сессии, имя ведущего берётся из профиля. Операции управления проверяют владельца. Права участников описаны в [MVP-API](MVP-API.md). Чтение не меняет статус. Последовательность `CREATED → TASKS_IMPORTED → IN_PROGRESS → COMPLETED` управляется подтверждением импорта, стартом и явным завершением после оценки всей очереди. Текущая задача — первая без итогового SP. Допустимы `0, 0.5, 1, 2, 3, 5, 8, 13, 20, 40, 100`. Повтор той же оценки возвращает сохранённый результат. Для одиночного режима `agreement` и `averageVotingTime` равны `null`.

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

Остальные роли — `DESCRIPTION`, `YOUTRACK_URL`, `PRIORITY`, `NOTES`, `TAGS`. Ссылки принимаются с HTTP(S), теги разделяются точкой с запятой. CSV использует UTF-8 с необязательным BOM и двойные кавычки. Разделитель по умолчанию — запятая, его можно настроить через `Csv:Delimiter`. `Csv:MaxBytes` и `Csv:MaxTasks` позволяют изменить инженерные значения по умолчанию (2 МиБ и 200 задач). Старые SP игнорируются. При отсутствии целевой колонки пользователь добавляет её в CSV вручную. Предпросмотр возвращает `rowNumber, isValid, errors` для каждой строки. Отмена удаляет черновик. Новая загрузка заменяет предыдущий черновик. При подтверждении сохраняются все корректные строки. После успешного импорта второй файл для той же сессии блокируется.

Ошибки API имеют вид `{"code":"TASK_NOT_CURRENT","message":"Подтвердите текущую задачу перед переходом к следующей."}`. 400 означает некорректные данные, 401 — необходим вход, 403 — недостаточно прав, 404 — ресурс отсутствует, 409 — конфликт состояния, 413 — превышен размер, 415 — неверное расширение файла, 429 — превышен лимит запросов. Ошибка отдельной строки не делает весь предпросмотр ошибочным. Например, пустому заголовку соответствует `{"field":"title","message":"Заголовок должен содержать от 1 до 500 символов."}`.

## Архитектура и хранение

После успешной разметки через `PUT /csv/preview` клиент сохраняет новый `previewId` вместе с показанным предпросмотром. Этот ID нужно передавать при подтверждении, отмене и следующем изменении разметки. Если другой запрос уже изменил разметку, прежний ID вернёт `409 STALE_PREVIEW`. Перечитайте текущий черновик через `GET /csv/preview` и покажите его перед новым подтверждением. Повтор успешного импорта с ID подтверждённой разметки по-прежнему возвращает `200` с `alreadyImported: true`. Миграция обновляет ID открытых размеченных черновиков, созданных старой версией API.

`GET /sessions/{id}` возвращает `400 INVALID_SESSION_ID` для некорректного UUID и `404 SESSION_NOT_FOUND` для несуществующей сессии. Временная ошибка подключения к PostgreSQL возвращает `503 DATABASE_UNAVAILABLE`.

`GET /summary` доступен владельцу на любом этапе, в том числе сразу после последней оценки до `POST /complete`. Итоги содержат все задачи в порядке очереди. У неоценённых задач `finalStoryPoints: null`. Подтверждённый ноль учитывается в `estimatedTasks`. До фиксации шаблона список пуст, счётчики и сумма равны нулю. Чтение итогов не меняет статус и позволяет вернуться к оценке.

В ошибке поля CSV возвращаются `sourceColumn` и `columnIndex` исходной колонки. Индекс начинается с нуля. У ошибки всей строки оба поля равны `null`. Для операций CSV действует настраиваемый таймаут `Csv:TimeoutSeconds` (по умолчанию 30 секунд). При превышении сервер возвращает `504 CSV_TIMEOUT`. Подтверждение импорта можно повторить с тем же `previewId`.

Маршруты сгруппированы в `Features/Auth`, `Sessions`, `Import` и `Estimation`. `SessionAccess` проверяет владельца, `CsvParser` разбирает файл, `CsvValidator` сопоставляет и проверяет строки, `AppDbContext` задаёт модель PostgreSQL. Ошибки преобразуются в HTTP-ответы на границе приложения.

| Таблица | Данные и ограничения |
| --- | --- |
| Users | UUID, профиль, хеш пароля, уникальный нормализованный email |
| Sessions | UUID, владелец, имя ведущего, статус и даты. Nullable ownerId сохраняет совместимость со старыми записями |
| CsvImports | Одна запись на сессию. ID предпросмотра, заголовки, строки, разметка и признак подтверждения |
| Tasks | UUID, сессия, внешний ID, позиция, поля задачи и итоговый SP. Уникальны внешний ID и позиция внутри сессии |

Импорт сохраняет очередь, разметку и статус одной транзакцией. Запись в рамках сессии берёт блокировку строки сессии, чтобы параллельные подтверждения не создавали дубликаты и не перезаписывали результат. Исходные значения хранятся для будущего экспорта. Состояние восстанавливается по UUID сессии из PostgreSQL. Границы модулей позволяют добавить роли участников и раунды независимо от парсинга CSV.

Роли колонок назначаются вручную, при подтверждении сохраняются все валидные строки, начало и конец оценки выделены в команды. Маршруты совместной оценки, исторических подсказок и экспорта описаны в [контрактах MVP](MVP-API.md).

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

## Управление очередью BE-03

Контракт проверен по [a12623d](https://github.com/Zarimotos/Poker-Plan/tree/a12623d/backend/PlanningPoker.Api/Features). В примерах ниже пути отсчитываются от `/api/v1/sessions/{id}`, идентификаторы сессии и задач являются UUID. Управление доступно владельцу с Bearer-токеном. При отказе политики HostAccount возможен `403 HTTP_403`, при проверке владельца — `403 OWNER_REQUIRED`. Отсутствие токена даёт 401, неизвестная сессия — `404 SESSION_NOT_FOUND`.

Подтверждение CSV фиксирует заголовки, разделитель и разметку. Повторный импорт запрещён (`409 ALREADY_IMPORTED`), повтор подтверждения того же импорта остаётся идемпотентным. Альтернативный переход `CREATED → IN_PROGRESS` по `POST /start` без тела удаляет черновик и фиксирует стандартный шаблон. Ответ 200 содержит сессию со статусом IN_PROGRESS, в том числе при повторе. После завершения приходит `409 SESSION_COMPLETED`. Первый раунд открывается вручную.

### Чтение

`GET /tasks` возвращает 200. Пример после старта без файла

```json
{
  "status":"IN_PROGRESS","revision":2,"totalTasks":0,"tasks":[],
  "queue":{"state":"empty","canImport":false,"canStart":false,"canAddTask":true,"canReorder":false,"canSkip":false,"canComplete":false,"canExport":false},
  "template":{"source":"standard","delimiter":",","headers":["id","title","description","url","priority","notes","tags","storyPoints"],
    "mapping":[{"columnIndex":0,"role":"TASK_ID"},{"columnIndex":1,"role":"TITLE"},{"columnIndex":2,"role":"DESCRIPTION"},{"columnIndex":3,"role":"YOUTRACK_URL"},{"columnIndex":4,"role":"PRIORITY"},{"columnIndex":5,"role":"NOTES"},{"columnIndex":6,"role":"TAGS"},{"columnIndex":7,"role":"FINAL_SP_TARGET"}]}
}
```

До фиксации template равен null, после CSV source равен import. Поля mapping связываются по индексу с нуля, у ATTRIBUTE есть attributeName. Полная задача содержит id, sessionId, externalId, title, description, youtrackUrl, priority, notes, tags, attributes, finalStoryPoints, status, position, createdAt, updatedAt, isManual и wasSkipped. Состояние queue.state принимает empty, pending или exhausted. В активной сессии `GET /tasks/current` различает `404 EMPTY_QUEUE` и `404 NO_PENDING_TASKS`. Сводка возвращает queue и revision. Пример полей сводки после одной оценки — `{"totalTasks":1,"estimatedTasks":1,"totalStoryPoints":0}`.

### Запись

| Метод | Пример тела | Успех |
| --- | --- | --- |
| POST /tasks | `{"fields":[{"columnIndex":0,"value":"X-1"},{"columnIndex":1,"value":"Отчёт"}]}` | 201 `{"taskId":"10628992-64bc-4bdb-9867-c11a0326164a","revision":3}` |
| PUT /tasks/order | `{"taskIds":["10628992-64bc-4bdb-9867-c11a0326164a","10628992-64bc-4bdb-9867-c11a0326164b"],"expectedRevision":5}` | 200 `{"revision":6}` |
| POST /tasks/{taskId}/skip | `{"expectedRevision":6}` | 200 `{"nextTaskId":"10628992-64bc-4bdb-9867-c11a0326164a","revision":7}` |
| POST /rounds | `{"taskId":"10628992-64bc-4bdb-9867-c11a0326164a","expectedRevision":7}` | 200 `{"roundId":"68ca4ccf-bbb5-4531-acec-22524fd12962","revision":8}` |

- Добавление и сортировка доступны в TASKS_IMPORTED и IN_PROGRESS. Иначе возможны 409 TEMPLATE_NOT_FIXED или SESSION_COMPLETED. Для создания передавайте `Idempotency-Key: task-1` по правилам создания сессии. Ключ необязательный, уникален внутри сессии. Повтор с теми же значениями даёт 200 и исходный taskId, изменение полей — 409 IDEMPOTENCY_KEY_REUSED. Неверный ключ даёт 400 INVALID_IDEMPOTENCY_KEY.
- ID и название обязательны, максимум 200 и 500 символов соответственно. Описание и заметки до 10000, ссылка HTTP(S). Пропуски заполняются пустыми строками. Повтор ID даёт 409 DUPLICATE_TASK_ID. Ошибки 400 — INVALID_TASK с errors, INVALID_TASK_FIELD для неверного или повторного индекса, null или нулевого символа, STORY_POINTS_NOT_ALLOWED для FINAL_SP_TARGET.
- Перестановка передаёт все PENDING ровно один раз, минимум две задачи. ESTIMATING и ESTIMATED остаются на месте, раунд сохраняется. Ошибка состава — 409 INVALID_TASK_ORDER. Пропуск убирает незавершённый раунд с голосами, переносит текущую задачу в конец и сохраняет wasSkipped. Ошибки 409 — SESSION_NOT_IN_PROGRESS, TASK_NOT_CURRENT, LAST_PENDING_TASK.
- Для порядка и пропуска обязательна expectedRevision из снимка. Для открытия раунда и одиночного `POST /tasks/{taskId}/estimate` она обязательна при wasSkipped, например `{"storyPoints":0,"expectedRevision":9}`. Пропуск ревизии даёт 400 REVISION_REQUIRED, несовпадение — 409 STALE_REVISION. Перечитайте state и заново проверьте действие. Одиночная оценка при открытом раунде даёт 409 ROUND_ACTIVE.
- `POST /complete` без тела доступен после оценки непустой очереди, возвращает сессию COMPLETED. Ошибки 409 — EMPTY_QUEUE и UNFINISHED_TASKS. До завершения добавление возобновляет оценку без потери итогов.
