import { StoryPointCard, type StoryPointCardState } from "./story-point-card";

export type VotingPanelState = "idle" | "pending" | "submitted" | "locked";

export interface VotingPanelProps {
  values: readonly number[];
  value: number | null;
  state?: VotingPanelState;
  disabled?: boolean;
  onChange: (value: number) => void;
  onConfirm: (value: number) => void;
}

export function VotingPanel({
  values,
  value,
  state = "idle",
  disabled = false,
  onChange,
  onConfirm,
}: VotingPanelProps) {
  const isDisabled = disabled || state !== "idle";
  const hasSelection = value !== null && values.includes(value);

  function getCardState(points: number): StoryPointCardState {
    if (state === "locked") return "locked";

    if (points === value) {
      if (state === "pending") return "pending";
      if (state === "submitted") return "submitted";

      return "selected";
    }

    return isDisabled ? "locked" : "default";
  }

  return (
    <section
      className="voting-panel"
      aria-label="Выбор Story Points"
      aria-busy={state === "pending"}
    >
      <div className="voting-panel__cards">
        {values.map((points) => (
          <StoryPointCard
            key={points}
            value={points}
            state={getCardState(points)}
            disabled={isDisabled}
            onSelect={onChange}
          />
        ))}
      </div>

      <div className="voting-panel__actions">
        <span className="voting-panel__status" role="status">
          {state === "pending"
            ? "Отправляем голос..."
            : state === "submitted"
              ? "Голос принят"
              : state === "locked" || disabled
                ? "Голосование закрыто"
                : hasSelection && value !== null
                  ? `Выбрано ${value.toLocaleString("ru-RU")} SP`
                  : "Выберите карту"}
        </span>

        <button
          type="button"
          className="btn btn--primary btn--full"
          disabled={isDisabled || !hasSelection}
          onClick={() => {
            if (value !== null && hasSelection && !isDisabled) {
              onConfirm(value);
            }
          }}
        >
          {state === "submitted"
            ? "Подтверждено"
            : state === "pending"
              ? "Отправка..."
              : "Подтвердить"}
        </button>
      </div>
    </section>
  );
}
