import { useEffect, useRef } from "react";
import { useForm } from "react-hook-form";
import { Link, useNavigate, useParams } from "react-router";
import { parseInvitation } from "../api/collaboration/invitations";
import { paths } from "../app/paths";
import { useJoin } from "../hooks/collaboration/useJoin";
import { Failure, run } from "./app-controls";

const statuses = {
  CREATED: "Подготовка",
  TASKS_IMPORTED: "Лобби",
  IN_PROGRESS: "Оценивание",
  COMPLETED: "Завершена",
};

export function JoinPage() {
  const { inviteCode } = useParams();
  return <JoinForm key={inviteCode ?? ""} invitation={inviteCode} />;
}

function JoinForm({ invitation }: { invitation?: string }) {
  const navigate = useNavigate();
  const join = useJoin();
  const currentInvitation = parseInvitation(invitation ?? "");
  const isLink = !!currentInvitation?.inviteToken;
  const codeForm = useForm<{ code: string }>({
    defaultValues: { code: invitation ?? "" },
  });
  const nameForm = useForm<{ name: string }>();
  const active = useRef(false);
  const started = useRef(false);
  const busy = join.isPreviewing || join.isJoining;

  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);

  async function enter(room: Promise<string | undefined>) {
    const id = await room;
    if (id && active.current)
      await navigate(paths.participant(id), { replace: true });
  }

  function lookup(value: string) {
    const existing = join.existingRoom(value);
    return enter(existing ? Promise.resolve(existing) : join.lookup(value));
  }

  async function submitCode(code: string) {
    const parsed = parseInvitation(code);
    const normalized = parsed?.inviteCode ?? parsed?.inviteToken;
    if (normalized && normalized !== currentInvitation?.inviteCode) {
      await navigate(`${paths.join}/${encodeURIComponent(normalized)}`, {
        replace: true,
      });
      return;
    }
    await lookup(code);
  }

  useEffect(() => {
    if (!invitation || started.current) return;
    started.current = true;
    run(() => lookup(invitation));
  });

  return (
    <main className="page-container page-container--narrow">
      <div className="card">
        <h1 className="page-title">Подключение участника</h1>
        {isLink ? (
          <p className="page-subtitle">Открыта ссылка приглашения.</p>
        ) : (
          <form
            onSubmit={(event) =>
              void codeForm.handleSubmit(({ code }) =>
                run(() => submitCode(code)),
              )(event)
            }
          >
            <label className="form-field">
              Код приглашения
              <input
                className="form-input"
                placeholder="XXX-XXX"
                required
                autoComplete="off"
                disabled={busy}
                {...codeForm.register("code")}
              />
              <span className="form-hint">Шесть латинских букв</span>
            </label>
            <button
              type="submit"
              className="btn btn--secondary"
              disabled={busy}
            >
              Проверить приглашение
            </button>
          </form>
        )}
        {join.isPreviewing && <p role="status">Проверяем приглашение…</p>}
        {!join.isPreviewing && join.preview && (
          <section className="join-room-info">
            <h2>{join.preview.sessionName}</h2>
            <p>
              Ведущий {join.preview.hostName} · {statuses[join.preview.status]}
            </p>
            {join.recoveryName ? (
              <>
                <p>
                  Восстановите подключение к этой комнате под именем{" "}
                  {join.recoveryName}.
                </p>
                <button
                  type="button"
                  className="btn btn--primary"
                  disabled={busy}
                  onClick={() => run(() => enter(join.recover()))}
                >
                  Восстановить подключение
                </button>
              </>
            ) : (
              <form
                onSubmit={(event) =>
                  void nameForm.handleSubmit(({ name }) =>
                    run(() => enter(join.join(name))),
                  )(event)
                }
              >
                <label className="form-field">
                  Отображаемое имя
                  <input
                    className="form-input"
                    required
                    maxLength={100}
                    disabled={busy}
                    {...nameForm.register("name")}
                  />
                </label>
                <button
                  type="submit"
                  className="btn btn--primary"
                  disabled={busy}
                >
                  {join.isJoining ? "Подключаем…" : "Подключиться"}
                </button>
              </form>
            )}
          </section>
        )}
        <Failure error={join.error} />
        {isLink && (
          <Link className="btn btn--ghost" to={paths.join}>
            Ввести другой код
          </Link>
        )}
      </div>
    </main>
  );
}
