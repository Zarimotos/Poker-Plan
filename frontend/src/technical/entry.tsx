import { useState } from "react";
import { useForm } from "react-hook-form";
import {
  Link,
  Navigate,
  useNavigate,
  useParams,
  useSearchParams,
} from "react-router";
import { authPath, paths } from "../app/paths";
import { useJoin } from "../hooks/collaboration/useJoin";
import { Failure, run, TechnicalPage } from "./common";

export function TechnicalHome() {
  return (
    <TechnicalPage>
      <h1>Planning Poker · T1</h1>
      <ul>
        <li>
          <Link to={paths.sessionList}>Сессии ведущего</Link>
        </li>
        <li>
          <Link to={authPath(paths.t1Login, paths.sessionList)}>
            Вход ведущего
          </Link>
        </li>
        <li>
          <Link to={authPath(paths.t1Register, paths.sessionList)}>
            Регистрация ведущего
          </Link>
        </li>
        <li>
          <Link to={paths.join}>Подключение участника</Link>
        </li>
      </ul>
    </TechnicalPage>
  );
}

export function TechnicalJoin() {
  const { inviteCode } = useParams();
  return <JoinForm key={inviteCode ?? ""} invitation={inviteCode} />;
}

function JoinForm({ invitation }: { invitation?: string }) {
  const nav = useNavigate();
  const join = useJoin();
  const lookup = useForm<{ code: string }>({
    defaultValues: { code: invitation ?? "" },
  });
  const form = useForm<{ name: string }>();
  const [submitted, setSubmitted] = useState(false);
  const knownRoom = invitation && join.existingRoom(invitation);
  if (knownRoom) return <Navigate replace to={paths.participant(knownRoom)} />;
  const enter = async (result: Promise<string>) => {
    await nav(paths.participant(await result), { replace: true });
  };
  const lookupCode = (code: string) =>
    run(async () => {
      const known = join.existingRoom(code);
      if (known) {
        await nav(paths.participant(known), { replace: true });
        return;
      }
      await join.lookup(code);
      setSubmitted(true);
    });

  return (
    <TechnicalPage>
      <h1>Подключение участника</h1>
      {join.recoveryName ? (
        <section>
          <p>
            Проверьте результат подключения к комнате «
            {join.preview?.sessionName}» под именем {join.recoveryName}.
          </p>
          <button
            disabled={join.isJoining}
            onClick={() => run(() => enter(join.recover()))}
          >
            Восстановить подключение
          </button>
          {invitation ? (
            <Link to={paths.join}>Другое приглашение</Link>
          ) : (
            <button
              type="button"
              disabled={join.isJoining}
              onClick={() => {
                join.resetPreview();
                setSubmitted(false);
              }}
            >
              Другое приглашение
            </button>
          )}
        </section>
      ) : (
        <>
          {!submitted && (
            <form
              onSubmit={lookup.handleSubmit(({ code }) => lookupCode(code))}
            >
              {invitation ? (
                <p>Открыта ссылка приглашения.</p>
              ) : (
                <label>
                  Код приглашения{" "}
                  <input
                    required
                    autoComplete="off"
                    {...lookup.register("code")}
                  />
                </label>
              )}
              <button disabled={join.isPreviewing}>
                {join.isPreviewing ? "Проверяем…" : "Проверить приглашение"}
              </button>
            </form>
          )}
          {join.preview && (
            <section>
              <h2>{join.preview.sessionName}</h2>
              <p>
                Ведущий {join.preview.hostName}. Статус {join.preview.status}.
              </p>
              <form
                onSubmit={form.handleSubmit(({ name }) =>
                  run(() => enter(join.join(name))),
                )}
              >
                <label>
                  Отображаемое имя{" "}
                  <input required maxLength={100} {...form.register("name")} />
                </label>
                <button disabled={join.isJoining}>
                  {join.isJoining ? "Подключаем…" : "Подключиться"}
                </button>
              </form>
              {invitation ? (
                <Link to={paths.join}>Другое приглашение</Link>
              ) : (
                <button
                  disabled={join.isJoining}
                  type="button"
                  onClick={() => {
                    join.resetPreview();
                    setSubmitted(false);
                  }}
                >
                  Другое приглашение
                </button>
              )}
            </section>
          )}
        </>
      )}
      <Failure error={join.error} />
      <Link to={paths.t1}>T1</Link>
    </TechnicalPage>
  );
}
