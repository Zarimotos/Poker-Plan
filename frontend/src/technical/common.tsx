import { useId, useState } from "react";
import type { PropsWithChildren } from "react";
import { Link } from "react-router";
import { ApiError } from "../api/client/error";
import { paths } from "../app/paths";

export function run(action: () => Promise<unknown>) {
  void Promise.resolve()
    .then(action)
    .catch(() => {});
}

export function Failure({ error }: { error: unknown }) {
  if (!error) return null;
  return (
    <p role="alert">
      {error instanceof ApiError ? (
        <>
          <code>{error.code}</code> · {error.message}
        </>
      ) : (
        "Не удалось выполнить действие."
      )}
    </p>
  );
}

export function TechnicalPage({ children }: PropsWithChildren) {
  return <main className="t1">{children}</main>;
}

export function TechnicalNav() {
  return (
    <nav aria-label="Технический интерфейс">
      <Link to={paths.t1}>T1</Link>
      <Link to={paths.sessionList}>Сессии</Link>
      <Link to={paths.join}>Вход участника</Link>
    </nav>
  );
}

export function CopyField({ label, value }: { label: string; value: string }) {
  const id = useId();
  const [message, setMessage] = useState("");
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setMessage("Скопировано");
    } catch {
      setMessage("Выделите значение и скопируйте вручную");
    }
  }
  return (
    <div className="t1-copy">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        readOnly
        value={value}
        onFocus={(event) => event.currentTarget.select()}
      />
      <button type="button" onClick={() => void copy()}>
        Копировать
      </button>
      {message && <span role="status">{message}</span>}
    </div>
  );
}
