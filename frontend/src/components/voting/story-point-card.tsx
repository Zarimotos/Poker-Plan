import "../../styles/voting.css";

export type StoryPointCardState =
  "default" | "selected" | "pending" | "submitted" | "locked";

export interface StoryPointCardProps {
  value: number;
  state?: StoryPointCardState;
  disabled?: boolean;
  onSelect: (value: number) => void;
}

const statusLabels: Record<StoryPointCardState, string> = {
  default: "",
  selected: "Выбрано",
  pending: "Отправка...",
  submitted: "Принято",
  locked: "Закрыто",
};

export function StoryPointCard({
  value,
  state = "default",
  disabled = false,
  onSelect,
}: StoryPointCardProps) {
  const isDisabled =
    disabled ||
    state === "pending" ||
    state === "submitted" ||
    state === "locked";

  const isSelected =
    state === "selected" || state === "pending" || state === "submitted";

  const statusLabel = statusLabels[state];

  return (
    <button
      type="button"
      className={`sp-card sp-card--${state}`}
      disabled={isDisabled}
      aria-pressed={isSelected}
      aria-label={
        `${value.toLocaleString("ru-RU")} Story Points` +
        (statusLabel ? `, ${statusLabel}` : "")
      }
      onClick={() => onSelect(value)}
    >
      <span className="sp-card__value">{value === 0.5 ? "½" : value}</span>

      {statusLabel && <span className="sp-card__status">{statusLabel}</span>}
    </button>
  );
}
