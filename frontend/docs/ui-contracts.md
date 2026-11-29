# Контракты для экранов

Ниже контракты первого пакета. Рабочие точки импорта находятся в `src/hooks/`. В `src/main.tsx` уже подключены `QueryClientProvider`, `AuthProvider` и роутер. Навигацией управляет экран или контроллер маршрута.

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
  isPending: boolean;
  error: ApiError | null;
}
```

Введите название длиной 1–100 символов после удаления крайних пробелов. Имя ведущего берётся из серверного профиля. Запускайте команду из явного действия пользователя и блокируйте повторную отправку во время запроса. После подтверждения откройте `paths.session(session.id)`.

При сетевой ошибке или неопределённом ответе повтор того же названия в рамках этого экземпляра хука использует тот же ключ идемпотентности. Смена названия и успешное создание завершают эту попытку. После размонтирования формы или обновления страницы ключ черновика не восстанавливается.

[Техническая форма создания](../src/pages/session-pages.tsx)

## Чтение сессии

Импорт из `src/hooks/sessions/useSession.ts`.

```ts
useSession(sessionId: string | undefined): {
  data: Session | undefined;
  error: ApiError | null;
  isLoading: boolean;
  isRefreshing: boolean;
  refresh(): Promise<Session | undefined>;
}
```

`Session` содержит `id`, `name`, `hostName`, `ownerId: string | null`, `status`, `createdAt`, `updatedAt`. Даты приходят строками ISO 8601. Статусы — `CREATED`, `TASKS_IMPORTED`, `IN_PROGRESS`, `COMPLETED`.

Берите ID из маршрута. `undefined` отключает запрос, некорректный UUID даёт `INVALID_SESSION_ID`. При `isRefreshing` сохраняйте доступные данные на экране. `refresh` отклоняет Promise при ошибке действующего запроса. Чтение сессии не меняет её состояние.

`ApiError` даёт `kind`, `code`, `message` и необязательный HTTP `status`. Ветвление по поведению стройте по `code` или `status`. Используйте `message` для отображения ошибки рядом с операцией.

## Разработка интерфейса с фикстурами

[Fixtures](../fixtures/host.ts) экспортирует профиль и сессии во всех четырёх состояниях. Для работы без сервера отделите компонент представления от подключения к хуку. Компонент можно отрисовать в тесте или локальном примере с `sessionFixtures.TASKS_IMPORTED` и `hostProfile`. В тестах, где нужен сам хук, подставляйте ответы через `vi.stubGlobal("fetch", ...)`. Пример с провайдерами и маршрутизацией есть в [host.test.tsx](../tests/host.test.tsx).

`npm run dev` и `npm run build` используют настоящий HTTP-клиент. Обычный запуск не импортирует `fixtures/`. Для будущих сценариев импорта в репозитории уже есть [серверные CSV-фикстуры](../../backend/PlanningPoker.Api.IntegrationTests/Fixtures/README.md).
