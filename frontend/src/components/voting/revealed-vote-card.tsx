import "../../styles/voting.css";

export interface RevealedVoteCardProps {
  name: string;
  value: number | null;
}

export function RevealedVoteCard({ name, value }: RevealedVoteCardProps) {
  const hasVote = value !== null;

  return (
    <article
      className={[
        "revealed-vote-card",
        !hasVote ? "revealed-vote-card--empty" : "",
      ].join(" ")}
    >
      <div
        className="revealed-vote-card__value"
        aria-label={
          hasVote
            ? `${value.toLocaleString("ru-RU")} Story Points`
            : "Нет голоса"
        }
      >
        {hasVote ? value.toLocaleString("ru-RU") : "—"}
      </div>

      <div className="revealed-vote-card__name">{name}</div>

      {!hasVote && <div className="revealed-vote-card__status">Нет голоса</div>}
    </article>
  );
}
