import "../../styles/voting.css";

export type ParticipantRole = "HOST" | "PARTICIPANT";

export type ParticipantStatus =
  "idle" | "waiting" | "selecting" | "voted" | "revealed";

export type ParticipantAvatarTone = "blue" | "purple" | "yellow" | "green";

export interface ParticipantCardProps {
  name: string;
  role: ParticipantRole;
  isSelf?: boolean;
  status?: ParticipantStatus;
  avatarTone?: ParticipantAvatarTone;
}

const statusLabels: Record<ParticipantStatus, string> = {
  idle: "",
  waiting: "Ожидает голосования",
  selecting: "Выбирает карту",
  voted: "Голос принят",
  revealed: "Голос раскрыт",
};

function getInitials(name: string): string {
  return (
    name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((word) => word[0] ?? "")
      .join("")
      .toUpperCase() || "?"
  );
}

export function ParticipantCard({
  name,
  role,
  isSelf = false,
  status = "idle",
  avatarTone = "purple",
}: ParticipantCardProps) {
  const roleLabel = role === "HOST" ? "Ведущий" : "Участник";

  const statusLabel = status === "idle" ? roleLabel : statusLabels[status];

  return (
    <article
      className={[
        "participant-card",
        `participant-card--${status}`,
        isSelf ? "participant-card--self" : "",
      ].join(" ")}
    >
      <div
        className={[
          "participant-card__avatar",
          `participant-card__avatar--${role === "HOST" ? "host" : avatarTone}`,
        ].join(" ")}
        aria-hidden="true"
      >
        {getInitials(name)}
      </div>

      <div className="participant-card__info">
        <div className="participant-card__name">
          {name}
          {isSelf
            ? " · Вы"
            : role === "HOST" && status !== "idle"
              ? " · Ведущий"
              : ""}
        </div>

        <div className="participant-card__status">{statusLabel}</div>
      </div>
    </article>
  );
}
