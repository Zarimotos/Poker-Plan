# Контракты API для MVP Planning Poker

Маршруты ниже используют префикс `/api/v1`. Формат ошибок описан в [основном контракте](API.md).

## Возврат к работе и вход

| Метод и путь | Успех | Поведение |
| --- | --- | --- |
| `GET /sessions?status=all&limit=25&cursor=…` | `200 {items, nextCursor}` | Только сессии текущего Host. `all` по умолчанию, `active` включает `CREATED, TASKS_IMPORTED, IN_PROGRESS`, `completed` включает `COMPLETED`. Элемент содержит `id, name, status, createdAt, updatedAt, totalTasks, estimatedTasks`. Сортировка по последнему обновлению от свежих к старым, затем по ID. `limit` от 1 до 100. Передайте `nextCursor` с тем же фильтром, `null` означает конец списка. |
| `GET /sessions/{id}/csv/preview` | `200 {previewId, fileName, columns, totalRows, mapping, preview}` | Только Host. `columns` содержат `{index, name}`. До разметки `mapping` и `preview` равны `null`. После разметки `preview` имеет форму ответа `PUT /csv/preview`. Чтение сохраняет текущий ID. При устаревшем ID перечитайте черновик и покажите его для подтверждения. После отмены или импорта возвращается `404 CSV_DRAFT_NOT_FOUND`. |
| `POST /auth/refresh` с `{refreshToken}` | `200 {tokenType, accessToken, expiresIn, refreshToken}` | Форма ответа совпадает со входом. Каждая успешная операция заменяет refresh-токен. При конкурирующих запросах на один токен только один получает новую пару. При `401` потребуется повторный вход. |

Фронтенд хранит актуальную пару и выполняет одно обновление одновременно. Утерянный ответ на успешное обновление может потребовать повторного входа. У гостя отдельный токен сессии. Маршрут обновления принимает выданный сервером refresh-токен Host без преобразований. API очищает истёкшие записи об использовании токенов каждый час. Регистрация, вход, обновление и вход гостя используют один лимит по IP на процесс.

## Совместная оценка

| Метод и путь | Запрос | Успех |
| --- | --- | --- |
| `POST /sessions/{id}/invitations` | Host | `200 {inviteCode}`. Существующий код можно запросить повторно до завершения сессии. |
| `POST /sessions/join` | `{inviteCode, displayName, joinAttemptId?}` | `200 {sessionId, participantId, participantToken, expiresIn}`. Имя от 1 до 100 символов, лимит 100 гостей. Токен привязан к сессии, срок доступа составляет семь суток от первого успешного входа. |
| `GET /sessions/{id}/state` | Host или токен гостя | `200 {sessionId, sessionName, host, progress, revision, status, role, participantId, currentTask, storyPointScale, participants, round, lastCompletedRound, canOpenRound}` |
| `POST /sessions/{id}/rounds` | Host, `{taskId}` | `200 {roundId, revision}`. Для текущей задачи, повтор возвращает тот же ID. |
| `PUT /sessions/{id}/rounds/{roundId}/vote` | Host или гость, `{storyPoints}` | `200 {ownVote, revision}`. Первый голос фиксируется. Повтор с тем же значением безопасен, изменение даёт `409 VOTE_ALREADY_CAST`. |
| `POST /sessions/{id}/rounds/{roundId}/reveal` | Host | `200 {phase, revision}`. После первого голоса Host может раскрыть карты. При пустом раунде возвращается `409 NO_VOTES`. |
| `POST /sessions/{id}/rounds/{roundId}/finalize` | Host, `{storyPoints}` | `200 {phase, finalStoryPoints, revision}`. Доступно после раскрытия. Сохраняет отдельный итог задачи. Повтор с тем же итогом безопасен. |
| `GET /sessions/{id}/tasks/{taskId}/comments` | Host или гость | `200 {items}`. Комментарии идут в порядке добавления. |
| `POST /sessions/{id}/tasks/{taskId}/comments` | Host или гость, `{text}` | `200 {id, taskId, authorId, displayName, text, createdAt}`. От 1 до 2000 символов, до 1000 комментариев на открытую сессию. |

Перед первым join сохраните приватный случайный UUID v4 (`crypto.randomUUID()`) как `joinAttemptId`. Если результат запроса неизвестен, повторите его с тем же кодом, именем и UUID. Сервер вернёт того же участника с оставшимся сроком доступа. UUID хранится на клиенте до получения ответа и пересылать его другим участникам не нужно. Затем сохраните `participantToken` и используйте его в `Authorization: Bearer <participantToken>` для восстановления вкладки. Изменение имени или истечение доступа при повторе даёт `409 JOIN_ATTEMPT_REUSED`. Запросы без UUID создают нового гостя.

`host` содержит `{id, displayName}`, `progress` — `{totalTasks, estimatedTasks}`. В `participants` входят `{id, displayName, role, hasVoted}`, роли принимают значения `HOST` и `PARTICIPANT`. `currentTask` равна `null`, если оценка ещё не началась или очередь исчерпана. `round` содержит раунд только для `currentTask` и равен `null` до его открытия. `lastCompletedRound` содержит `{id, taskId, phase, finalStoryPoints}` предыдущего завершённого раунда либо `null`. `canOpenRound` показывает, доступно ли действие текущему пользователю.

`round` содержит `id, taskId, phase, ownVote, votes, statistics, finalStoryPoints`. Фазы идут в порядке `VOTING → REVEALED → FINALIZED`. Во время голосования `votes` и `statistics` равны `null`. После раскрытия доступны `votes: [{participantId, storyPoints}]` и `statistics: {voteCount, min, max, average}`. Нулевой голос передаётся числом. Отсутствие своего голоса передаётся как `ownVote: null`. Открытый групповой раунд требует финализации через маршрут раунда. Одиночная оценка доступна через прежний маршрут, когда открытого раунда нет.

Подключайтесь к SignalR на `/api/v1/hubs/sessions` с bearer-токеном и вызывайте `Subscribe(sessionId)`. После подтверждения подписки прочитайте снимок. Событие `SessionChanged {sessionId, revision}` сообщает о зафиксированном изменении. Клиент перечитывает снимок, если версия события новее отображаемой. После переподключения повторите подписку и чтение. При возврате фокуса можно перечитать снимок для обработки пропущенного уведомления. Для развёртывания с несколькими репликами понадобится общий канал доставки SignalR.

## Исторические эталоны

`GET /sessions/{id}/tasks/{taskId}/similar?limit=5` доступен владельцу и возвращает `200 {status, items}`. Элемент содержит `id, title, storyPoints, url`, ссылка может быть `null`. Пустой доступный результат возвращается со статусом `ready`. Пока у Host нет задач с итоговым SP из других завершённых сессий, статус равен `unavailable`. Допустимый `limit` от 1 до 20.

Для MVP BM25 ранжирует задачи по заголовку, описанию и тегам среди последних 1000 оценённых задач владельца. Давность определяется временем обновления самой задачи. Отдельная выгрузка заказчика и проверка качества на ней остаются открытыми задачами. [Результаты исследования](Research/PRE-05/README.md)

## CSV и экспорт

Импорт принимает UTF-8 с необязательным BOM, разделителем-запятой и двойными кавычками. Точка с запятой может находиться внутри ячейки.

`GET /sessions/{id}/csv/export` возвращает `200 text/csv; charset=utf-8` и `Content-Disposition` с именем файла для владельца завершённой сессии. До завершения возвращается `409 SESSION_NOT_COMPLETED`. Для завершённой сессии без импорта возвращается `404 CSV_IMPORT_NOT_FOUND`. Итоговый SP записывается по индексу целевой колонки. Сохраняются порядок записей, значения остальных ячеек и содержимое некорректных записей, включая их прежний SP. Выгрузка сериализует ячейки с кавычками и разделяет записи переносами CRLF.

## Контракты на согласовании

- **Приглашения.** Предлагается вернуть `{inviteCode, invitePath}` из `POST /sessions/{id}/invitations`. `inviteCode` — шесть латинских букв без учёта регистра. `invitePath` — `/join/{inviteToken}` с отдельным непрозрачным идентификатором ссылки. Для join клиент передаёт либо `inviteCode`, либо `inviteToken`. Предлагается допускать подключение после старта и освобождать короткий код при завершении. Уже выданный гостевой токен сохраняет доступ к своей сессии.
- **История сессии.** Предлагаются `GET/PUT/DELETE /sessions/{id}/history` для Host. `PUT` с multipart-полем `file` заменяет выборку после валидации. Предлагаемые заголовки UTF‑8 CSV с запятой — `id,title,storyPoints`, опционально `description,url,tags`. Ответ возвращает `{fileName, totalRows, acceptedRows, rejectedRows, errors}`, где ошибка содержит `{rowNumber, field, code, message}`. Если валидных строк нет, предлагается сохранить прежний набор и вернуть ошибки. После старта изменение выборки возвращает `409 HISTORY_LOCKED`.
- **Поиск по истории сессии.** Предлагается развить `GET /sessions/{id}/tasks/{taskId}/similar?limit=5` для обеих ролей. Поиск выполняется по зафиксированной истории данной сессии и только для текущей задачи. Элемент возвращает `{id, title, description, storyPoints, url}`. `unavailable` означает отсутствие выборки, `ready` с пустым списком — отсутствие совпадений, ошибка поиска возвращается отдельным HTTP-ответом. Предлагаемый предел выдачи — пять задач.
