import { Link, useParams } from "react-router";
import { paths } from "../../app/paths";

export function JoinPage() {
  const { inviteCode } = useParams();
  return (
    <main className="page-container page-container--narrow">
      <div className="card">
        <span
          className="badge badge--success"
          style={{ marginBottom: "0.75rem" }}
        >
          Гостевой вход
        </span>
        <h1 className="page-title">Подключение участника</h1>
        {inviteCode && (
          <p
            style={{
              padding: "0.75rem 1rem",
              background: "var(--primary-soft)",
              color: "var(--primary)",
              borderRadius: "var(--radius-md)",
              fontWeight: 600,
              fontFamily: "monospace",
              fontSize: "1.05rem",
            }}
          >
            Код приглашения: {inviteCode}
          </p>
        )}
        <p className="page-subtitle">
          Подключение станет доступно после интеграции серверного API для
          участников.
        </p>
        <Link to={paths.home} className="btn btn--secondary btn--full">
          На главную
        </Link>
      </div>
    </main>
  );
}
