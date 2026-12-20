import { useId, useState } from "react";
import { ApiError } from "../api/client/error";

export function run(action: () => Promise<unknown>) {
  void Promise.resolve()
    .then(action)
    .catch(() => {});
}

export function Failure({
  error,
  showCode = false,
}: {
  error: unknown;
  showCode?: boolean;
}) {
  if (!error) return null;
  return (
    <p role="alert" className="alert alert--error">
      {error instanceof ApiError ? (
        <>
          {showCode && (
            <>
              <code>{error.code}</code> ·{" "}
            </>
          )}
          {error.message}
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
    <div className="copy-field">
      <label className="form-field" htmlFor={id}>
        {label}
      </label>
      <div className="copy-field__controls">
        <input
          id={id}
          className="form-input"
          readOnly
          value={value}
          onFocus={(event) => event.currentTarget.select()}
        />
        <button
          className="btn btn--secondary"
          type="button"
          onClick={() => void copy()}
          aria-label={`Копировать: ${label}`}
        >
          Копировать
        </button>
      </div>
      {message && <span role="status">{message}</span>}
    </div>
  );
}
