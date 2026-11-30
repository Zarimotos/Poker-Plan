# Контракты для экранов

Ниже контракты действующего сценария ведущего. Рабочие точки импорта находятся в `src/hooks/`. В `src/main.tsx` уже подключены `QueryClientProvider`, `AuthProvider` и роутер. Навигацией управляет экран или контроллер маршрута.

## Вход ведущего

Импорт из `src/hooks/auth/useAuth.ts`.

```ts
type AuthStatus = "anonymous" | "checking" | "authenticated" | "unavailable";

interface AuthAction {
  isPending: boolean;
  error: ApiError | null;
}

interface AuthContract {
  status: AuthStatus;
  user: HostProfile | null;
  profileError: ApiError | null;
  loginState: AuthAction;
  registerState: AuthAction;
  login(input: LoginInput): Promise<HostProfile>;
  register(input: RegisterInput): Promise<HostProfile>;
  logout(): void;
  refreshProfile(): Promise<void>;
}
```

- `HostProfile` содержит `id`, `displayName`, `email`. Поля `LoginInput` — `email` и `password`. У `RegisterInput` есть ещё `displayName`.
- `register` создаёт аккаунт. После успеха экран регистрации перенаправляет на вход, сохраняя адрес возврата.
- `login` проверяет учётные данные и получает профиль. При статусе `authenticated` экран открывает согласованный маршрут ведущего через `safeHostReturnTo`. Неудачный вход даёт ошибку рядом с формой.
- `checking` означает проверку сохранённого входа. При `unavailable` без профиля экран может предложить повторить `refreshProfile()`. Результат проверки отражается в `status` и `profileError`.
- Действия `login` и `register` отклоняют Promise при ошибке. Ошибка операции доступна в соответствующем состоянии. Блокируйте submit, пока `isPending` истинно.
- В `sessionStorage` хранятся только непрозрачный access token и время истечения. Выход, истечение срока и `401` защищённого запроса очищают вход и приватный кэш. Выход действует локально. Код страницы получает профиль и действия, токен используют внутренние запросы. Если браузер блокирует хранилище, вход действует до обновления страницы. Токен доступен скриптам того же origin, поэтому пользовательский CSV и ответы API отображайте как текст.
- `/join` и `/join/:inviteCode` открываются без аккаунта Host. Гостевые данные и управление входом участника появятся после согласования API.

[Технические формы входа и регистрации](../src/pages/entry-pages.tsx)

## Создание сессии

Импорт из `src/hooks/sessions/useCreateSession.ts`.

```ts
{
  createSession(name: string): Promise<Session>;
  retryCreation(): Promise<Session>;
  discardCreation(): void;
  pendingCreation: { name: string } | null;
  createdSession: Session | undefined;
  isPending: boolean;
  error: ApiError | null;
}
```

`createSession` начинает новую операцию. Принимает название длиной 1–100 символов после удаления крайних пробелов. Имя ведущего берётся из серверного профиля. После успеха откройте `paths.session(session.id)` по результату Promise или `createdSession`.

- Перед отправкой клиент сохраняет аккаунт Host, нормализованное название и UUID ключа в `sessionStorage`. `pendingCreation` восстанавливается при возврате к форме и после обновления вкладки. Запись другого аккаунта не участвует в восстановлении.
- При `pendingCreation` покажите исходное название и два отдельных действия. `retryCreation` отправляет сохранённые параметры и прежний ключ. `discardCreation` удаляет локальную запись. Предупредите, что сервер мог уже создать сессию и после отказа новая попытка с новым ключом может создать ещё одну.
- Успешный ответ очищает запись. Серверный отказ именно из-за названия или ключа очищает её, позволяя исправить ввод. После `429` можно повторить сохранённую команду позже. После `401` потребуется снова войти в тот же аккаунт. При неопределённом результате запись сохраняется. Во время запроса блокируйте отправку и отказ.
- При запрете `sessionStorage` браузером попытка сохраняется только в памяти текущего документа. Создание восстанавливается в той же вкладке. API поиска ранее созданной сессии по названию нет.

[Техническая форма создания](../src/pages/session-pages.tsx)

## Чтение сессии и связанных данных

```ts
useSession(sessionId: string | undefined): {
  data: Session | undefined;
  error: ApiError | null;
  isStale: boolean;
  isLoading: boolean;
  isRefreshing: boolean;
  refresh(): Promise<Session | undefined>;
}
```

`Session` содержит `id`, `name`, `hostName`, `ownerId: string | null`, `status`, `createdAt`, `updatedAt`. Даты — строки ISO 8601. Статусы — `CREATED`, `TASKS_IMPORTED`, `IN_PROGRESS`, `COMPLETED`. Некорректный UUID даёт `INVALID_SESSION_ID`. `undefined` отключает запрос.

Общее правило для хуков чтения. После `403` или `404` скрывайте снимок до нового успешного ответа. Отказ доступа к сессии очищает также её связанные данные. При временной сетевой ошибке, таймауте или `5xx` можно показывать предыдущий снимок с предупреждением `isStale`. Команды требуют актуальных данных. При `isRefreshing` оставляйте видимыми доступные данные. `refresh()` отклоняет Promise при ошибке действующего запроса.

`ApiError` из `src/api/client/error.ts` содержит `kind`, `code`, `message` и необязательный HTTP `status`. Локальный дедлайн даёт `kind: "timeout"`, `code: "REQUEST_TIMEOUT"`. Серверный таймаут остаётся HTTP-ошибкой со своим кодом, например `504 CSV_TIMEOUT`. Внешняя отмена сохраняет исходную причину `AbortSignal`. Изменяющие запросы выполняются по явной команде. После неопределённого результата перечитывайте состояние сервера.

## CSV и очередь

`useCsvImport(sessionId)` экспортируется из `src/hooks/import/useCsvImport.ts`.

| Поле или метод                                        | Применение                                                                                                                         |
| ----------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `stage`                                               | `select`, `mapping`, `preview`                                                                                                     |
| `file: CsvUpload \| null`                             | `previewId`, `totalRows`, колонки с нулевыми индексами                                                                             |
| `mapping: ColumnMapping[]`, `setMapping(mapping)`     | Назначения с `columnIndex`, `role` и опциональным `attributeName`. Любое изменение сбрасывает предпросмотр                         |
| `preview: CsvPreview \| null`                         | Количество строк, корректных задач и ошибочных строк, предупреждение и `tasks[]`                                                   |
| `pending`, `error`                                    | Текущая операция `upload\|validate\|confirm\|cancel` или `null`, ошибка операции                                                   |
| `canEdit`, `canConfirm`, `confirmationUncertain`      | Доступность действий, возможность повтора подтверждения того же предпросмотра                                                      |
| `upload(file)`, `validate()`, `confirm()`, `cancel()` | Асинхронные операции. Отмена удаляет серверный черновик. Подтверждение возвращает `importedCount` и опциональное `alreadyImported` |

Показывайте индексы колонок как номера с единицы. Названия могут быть пустыми и повторяться. Обязательны `TASK_ID`, `TITLE`, `FINAL_SP_TARGET`. Для повторяемой роли `ATTRIBUTE` нужны отдельные непустые уникальные имена. Роли экспортируются как `columnRoles` и `requiredColumnRoles`. Если целевой колонки нет, предложите добавить её в исходный CSV и загрузить файл заново.

Ошибки строк содержат `rowNumber` у задачи и `field`, `message`, `sourceColumn`, `columnIndex` у ошибки, с nullable значениями у ошибок всей строки. Допустимость строк определяет сервер. Подтверждаются все корректные строки, при нуле корректных импорт заблокирован. После неопределённого подтверждения перечитывается серверная очередь. Ручной повтор использует тот же `previewId`, пока черновик доступен. При `STALE_PREVIEW` загрузите файл заново. Неподтверждённая разметка после обновления не восстанавливается. У текущего API один серверный черновик на сессию без версии разметки, поэтому назначайте колонки в одной вкладке.

`useTaskQueue(sessionId)` из `src/hooks/sessions/useTaskQueue.ts` использует тот же контракт чтения. `data` содержит `{ totalTasks, tasks: SessionTask[] }` в серверном порядке. До подтверждения импорта очередь пуста.

[Технический компонент CSV](../src/pages/csv-panel.tsx)

## Оценка и итоги

- `useVoting(sessionId)` из `src/hooks/sessions/useVoting.ts` возвращает `current` со значением `undefined`, `{ state: "finished" }` или `{ state: "ready", task, progress, storyPointScale }`. `hasFinished` ведёт к итогам после последней задачи или `NO_PENDING_TASKS`.
- `start(): Promise<Session>` доступен после импорта. `confirmEstimate({ taskId, storyPoints })` возвращает `{ task, nextTaskId, hasNextTask }`. Используйте внутренний `task.id`. `externalId` предназначен для отображения. Выбор карты локальный, сбрасывайте его при смене `task.id`. Показывайте ошибки и pending через `startState` и `estimateState`. Для кнопок есть `canStart` и `canEstimate`. Общие состояния чтения — `error`, `isStale`, `isLoading`, `isRefreshing`, `refresh`.
- `useSessionSummary(sessionId)` из `src/hooks/sessions/useSessionSummary.ts` возвращает `data` со статусом, счётчиками, суммой, метриками и задачами, а также состояния чтения. Доступен просмотр частичных итогов и возврат к оценке. `null` означает отсутствие SP или метрики, а `0` — сохранённую оценку.
- После неопределённого подтверждения SP запросы чтения сверяют текущую задачу с сервером. Если задача осталась прежней, `retryStoryPoints` содержит исходное число для ручного повтора. В текущем экране повтор с другим числом отклоняется. При переходе к другой задаче используйте её актуальное состояние.
- `complete(): Promise<Session>` — отдельная команда Host. Кнопка доступна по `canComplete` после оценки всей очереди. `completeState` содержит `isPending` и `error`. Открытие итогов не завершает сессию. После обновления страницы статус, очередь и оценки загружаются с сервера по UUID сессии.

[Технические компоненты очереди, оценки и итогов](../src/pages/host-workflow.tsx)

## Разработка интерфейса с фикстурами

В [host.ts](../fixtures/host.ts) есть профиль и все четыре состояния сессии. В [workflow.ts](../fixtures/workflow.ts) есть пустая и частичная очередь, текущая задача, частичные и окончательные итоги, CSV с неоднозначными заголовками и предпросмотр с ошибками строк. Для работы без сервера передавайте фикстуры в компоненты представления. Для тестов хуков можно подставлять ответы на уровне `fetch`, как в [workflow.test.tsx](../tests/workflow.test.tsx).

Обычный dev-сервер и production-сборка используют реальный API. [Серверные CSV-фикстуры](../../backend/PlanningPoker.Api.IntegrationTests/Fixtures/README.md) подходят для ручного прогона.
