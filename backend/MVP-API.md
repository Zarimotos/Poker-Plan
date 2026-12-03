# Контракты API для MVP Planning Poker

Маршруты ниже используют префикс `/api/v1`. Формат ошибок описан в [основном контракте](API.md).

## Возврат к работе и вход

| Метод и путь | Успех | Поведение |
| --- | --- | --- |
| `GET /sessions?status=all&limit=25&cursor=…` | `200 {items, nextCursor}` | Только сессии текущего Host. `all` по умолчанию, `active` включает `CREATED, TASKS_IMPORTED, IN_PROGRESS`, `completed` включает `COMPLETED`. Элемент содержит `id, name, status, createdAt, updatedAt, totalTasks, estimatedTasks`. Сортировка по последнему обновлению от свежих к старым, затем по ID. `limit` от 1 до 100. Передайте `nextCursor` с тем же фильтром, `null` означает конец списка. |
| `GET /sessions/{id}/csv/preview` | `200 {previewId, fileName, columns, totalRows, mapping, preview}` | Только Host. `columns` содержат `{index, name}`. До разметки `mapping` и `preview` равны `null`. После разметки `preview` имеет форму ответа `PUT /csv/preview`. Чтение сохраняет текущий ID. При устаревшем ID перечитайте черновик и покажите его для подтверждения. После отмены или импорта возвращается `404 CSV_DRAFT_NOT_FOUND`. |
| `POST /auth/refresh` с `{refreshToken}` | `200 {tokenType, accessToken, expiresIn, refreshToken}` | Форма ответа совпадает со входом. Каждая успешная операция заменяет refresh-токен. При конкурирующих запросах на один токен только один получает новую пару. При `401` потребуется повторный вход. |

Фронтенд хранит актуальную пару и выполняет одно обновление одновременно. Утерянный ответ на успешное обновление может потребовать повторного входа. У гостя отдельный токен сессии. Маршрут обновления принимает выданный сервером refresh-токен Host без преобразований. API очищает истёкшие записи об использовании токенов каждый час. Регистрация, вход и обновление используют один лимит по IP на процесс. Для гостевого join и предпросмотра приглашения действует отдельный общий лимит.

## Совместная оценка

| Метод и путь | Запрос | Успех |
| --- | --- | --- |
| `POST /sessions/{id}/invitations` | Host | `200 {inviteCode, invitePath}`. Код состоит из шести латинских букв без учёта регистра. Путь имеет форму `/join/{inviteToken}`. Новые гости могут входить до завершения сессии. |
| `POST /sessions/join/preview` | `{inviteCode}` или `{inviteToken}` | `200 {sessionName, hostName, status, inviteToken}`. Предпросмотр открытой комнаты, запрос входит в лимит попыток. Для последующего join можно использовать возвращённый `inviteToken`. |
| `POST /sessions/join` | `{inviteCode, displayName, joinAttemptId?}` или `{inviteToken, displayName, joinAttemptId?}` | `200 {sessionId, participantId, participantToken, expiresIn}`. Имя от 1 до 100 символов, лимит 100 гостей. Токен привязан к сессии, срок доступа составляет семь суток от первого успешного входа. |
| `GET /sessions/{id}/state` | Host или токен гостя | `200 {sessionId, sessionName, host, progress, revision, status, role, participantId, currentTask, storyPointScale, participants, round, lastCompletedRound, canOpenRound}` |
| `POST /sessions/{id}/rounds` | Host, `{taskId}` | `200 {roundId, revision}`. Для текущей задачи, повтор возвращает тот же ID. |
| `PUT /sessions/{id}/rounds/{roundId}/vote` | Host или гость, `{storyPoints}` | `200 {ownVote, revision}`. Первый голос фиксируется. Повтор с тем же значением безопасен, изменение даёт `409 VOTE_ALREADY_CAST`. |
| `POST /sessions/{id}/rounds/{roundId}/reveal` | Host | `200 {phase, revision}`. После первого голоса Host может раскрыть карты. При пустом раунде возвращается `409 NO_VOTES`. |
| `POST /sessions/{id}/rounds/{roundId}/finalize` | Host, `{storyPoints}` | `200 {phase, finalStoryPoints, revision}`. Доступно после раскрытия. Сохраняет отдельный итог задачи. Повтор с тем же итогом безопасен. |
| `GET /sessions/{id}/summary` | Host или токен гостя | Host читает сводку во время оценки, гость получает сводку после завершения. До завершения гостевой запрос возвращает `409 SESSION_NOT_COMPLETED`. |
| `GET /sessions/{id}/tasks/{taskId}/comments` | Host или гость | `200 {items}`. Комментарии идут в порядке добавления. |
| `POST /sessions/{id}/tasks/{taskId}/comments` | Host или гость, `{text}` | `200 {id, taskId, authorId, displayName, text, createdAt}`. От 1 до 2000 символов, до 1000 комментариев на открытую сессию. |

Перед первым join сохраните приватный случайный UUID v4 (`crypto.randomUUID()`) как `joinAttemptId`. Если результат запроса неизвестен, повторите его с тем же кодом, именем и UUID. Сервер вернёт того же участника с оставшимся сроком доступа. UUID хранится на клиенте до получения ответа и пересылать его другим участникам не нужно. Затем сохраните `participantToken` и используйте его в `Authorization: Bearer <participantToken>` для восстановления вкладки. Изменение имени или истечение доступа при повторе даёт `409 JOIN_ATTEMPT_REUSED`. Запросы без UUID создают нового гостя.

При завершении шестибуквенный код освобождается. Ссылка продолжает ссылаться на свою исходную сессию и отклоняет новые подключения. У уже подключившихся гостей остаётся доступ к сводке в рамках срока действия токена.

`host` содержит `{id, displayName}`, `progress` — `{totalTasks, estimatedTasks}`. В `participants` входят `{id, displayName, role, hasVoted}`, роли принимают значения `HOST` и `PARTICIPANT`. `currentTask` равна `null`, если оценка ещё не началась или очередь исчерпана. `round` содержит раунд только для `currentTask` и равен `null` до его открытия. `lastCompletedRound` содержит `{id, taskId, phase, finalStoryPoints}` предыдущего завершённого раунда либо `null`. `canOpenRound` показывает, доступно ли действие текущему пользователю.

`round` содержит `id, taskId, phase, ownVote, votes, statistics, finalStoryPoints`. Фазы идут в порядке `VOTING → REVEALED → FINALIZED`. Во время голосования `votes` и `statistics` равны `null`. После раскрытия доступны `votes: [{participantId, storyPoints}]` и `statistics: {voteCount, min, max, average}`. Нулевой голос передаётся числом. Отсутствие своего голоса передаётся как `ownVote: null`. Открытый групповой раунд требует финализации через маршрут раунда. Одиночная оценка доступна через прежний маршрут, когда открытого раунда нет.

Подключайтесь к SignalR на `/api/v1/hubs/sessions` с bearer-токеном и вызывайте `Subscribe(sessionId)`. После подтверждения подписки прочитайте снимок. Событие `SessionChanged {sessionId, revision}` сообщает о зафиксированном изменении. Клиент перечитывает снимок, если версия события новее отображаемой. После переподключения повторите подписку и чтение. При возврате фокуса можно перечитать снимок для обработки пропущенного уведомления. Для развёртывания с несколькими репликами понадобится общий канал доставки SignalR.

## Исторические эталоны

Host загружает отдельный CSV через `PUT /sessions/{id}/history` с multipart-полем `file`. Обязательные заголовки — `id,title,storyPoints`. Дополнительные заголовки — `description,url,tags`. Регистр заголовков игнорируется. SP записываются с десятичной точкой, теги разделяются точкой с запятой. Кодировка, разделитель и лимиты совпадают с настройками импорта очереди.

Ответ `200 {fileName, totalRows, acceptedRows, rejectedRows, errors}` подтверждает полную замену выборки пригодными строками. Ошибка строки содержит `{rowNumber, field, code, message}`. Если пригодных строк нет, API возвращает `422 HISTORY_NO_VALID_ROWS` с отчётом в `report` и сохраняет прежнюю выборку. `GET /sessions/{id}/history` возвращает последний сохранённый отчёт или `404 HISTORY_NOT_FOUND`. `DELETE /sessions/{id}/history` удаляет выборку. Загрузка и удаление после старта возвращают `409 HISTORY_LOCKED`.

`GET /sessions/{id}/tasks/{taskId}/similar?limit=5` доступен Host и гостям для текущей задачи. BM25 ранжирует отдельную историю этой сессии по заголовку, описанию и тегам. Ответ `200 {status, items}` содержит элементы `{id, title, description, storyPoints, url}`. `unavailable` означает отсутствие выборки, `ready` с пустым списком — отсутствие совпадений. При смене задачи устаревший запрос получает `409 TASK_NOT_CURRENT`. Отдельная проверка качества на данных заказчика остаётся открытой. [Результаты исследования](Research/PRE-05/README.md)

## CSV и экспорт

Импорт принимает UTF-8 с необязательным BOM и двойными кавычками. По умолчанию разделитель — запятая. При необходимости задайте другой видимый символ в `Csv:Delimiter`. Для Docker Compose укажите `PLANNING_POKER_CSV_DELIMITER=;` в `backend/.env` и перезапустите API через `docker compose up -d api`. При запуске без Docker задайте `Csv__Delimiter` в окружении API. Настройка применяется к новым загрузкам очереди и истории. Ответы загрузки и восстановления CSV-черновика содержат `delimiter`. Экспорт использует разделитель, сохранённый вместе с импортом.

`GET /sessions/{id}/csv/export` возвращает `200 text/csv; charset=utf-8` и `Content-Disposition` с именем файла для владельца завершённой сессии. До завершения возвращается `409 SESSION_NOT_COMPLETED`. Для завершённой сессии без импорта возвращается `404 CSV_IMPORT_NOT_FOUND`. Итоговый SP записывается по индексу целевой колонки. Сохраняются порядок записей, значения остальных ячеек и содержимое некорректных записей, включая их прежний SP. Выгрузка сериализует ячейки с кавычками и разделяет записи переносами CRLF.
