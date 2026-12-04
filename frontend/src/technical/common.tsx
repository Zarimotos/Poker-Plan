import { useId, useState } from "react";
import { ApiError } from "../api/client/error";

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
