import { useForm } from "react-hook-form";
import {
  Link,
  Navigate,
  useNavigate,
  useParams,
  useSearchParams,
} from "react-router";
import { authPath, paths, safeHostReturnTo } from "../app/paths";
import { useAuth } from "../hooks/auth/useAuth";
import type { LoginInput, RegisterInput } from "../hooks/auth/useAuth";

export function HomePage() {
  return (
    <main>
      <h1>Planning Poker</h1>
      <ul>
        <li>
          <Link to={paths.newSession}>Создать сессию</Link>
        </li>
        <li>
          <Link to={paths.join}>Подключиться к сессии</Link>
        </li>
      </ul>
    </main>
  );
}

export function LoginPage() {
  const auth = useAuth();
  const { register, handleSubmit } = useForm<LoginInput>();
  const [params] = useSearchParams();
  const returnTo = safeHostReturnTo(params.get("returnTo"));

  if (auth.status === "authenticated")
    return <Navigate replace to={returnTo} />;

  const submit = handleSubmit(async (values) => {
    await auth.login(values).catch(() => {});
  });

  return (
    <main>
      <h1>Вход ведущего</h1>
      <form onSubmit={(event) => void submit(event)}>
        <fieldset disabled={auth.loginState.isPending}>
          <label>
            Электронная почта{" "}
            <input
              type="email"
              autoComplete="email"
              required
              {...register("email")}
            />
          </label>
          <label>
            Пароль{" "}
            <input
              type="password"
              autoComplete="current-password"
              required
              {...register("password")}
            />
          </label>
          <button type="submit">Войти</button>
        </fieldset>
      </form>
      {auth.loginState.error && (
        <p role="alert">{auth.loginState.error.message}</p>
      )}
      <Link to={authPath(paths.register, returnTo)}>Зарегистрироваться</Link>
    </main>
  );
}

export function RegisterPage() {
  const auth = useAuth();
  const navigate = useNavigate();
  const { register, handleSubmit } = useForm<RegisterInput>();
  const [params] = useSearchParams();
  const loginPath = authPath(
    paths.login,
    safeHostReturnTo(params.get("returnTo")),
  );

  const submit = handleSubmit(async (values) => {
    try {
      await auth.register(values);
      void navigate(loginPath, { replace: true });
    } catch {
      // The hook exposes the error for the form.
    }
  });

  return (
    <main>
      <h1>Регистрация ведущего</h1>
      <form onSubmit={(event) => void submit(event)}>
        <fieldset disabled={auth.registerState.isPending}>
          <label>
            Имя{" "}
            <input
              autoComplete="name"
              required
              maxLength={100}
              {...register("displayName")}
            />
          </label>
          <label>
            Электронная почта{" "}
            <input
              type="email"
              autoComplete="email"
              required
              {...register("email")}
            />
          </label>
          <label>
            Пароль{" "}
            <input
              type="password"
              autoComplete="new-password"
              required
              minLength={8}
              maxLength={128}
              {...register("password")}
            />
          </label>
          <button type="submit">Зарегистрироваться</button>
        </fieldset>
      </form>
      {auth.registerState.error && (
        <p role="alert">{auth.registerState.error.message}</p>
      )}
      <Link to={loginPath}>Войти</Link>
    </main>
  );
}

export function JoinPage() {
  const { inviteCode } = useParams();
  return (
    <main>
      <h1>Подключение участника</h1>
      {inviteCode && <p>Код приглашения: {inviteCode}</p>}
      <p>
        Подключение станет доступно после интеграции серверного API для
        участников.
      </p>
      <Link to={paths.home}>На главную</Link>
    </main>
  );
}
