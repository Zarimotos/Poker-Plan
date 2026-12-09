import { useState } from "react";

const DEMO_CARDS = [
  "0",
  "½",
  "1",
  "2",
  "3",
  "5",
  "8",
  "13",
  "20",
  "40",
  "100",
  "?",
  "☕",
];

export function HeroDemoBoard() {
  const [selectedCard, setSelectedCard] = useState("5");

  return (
    <div>
      <div className="demo-board">
        <div className="demo-board__top">
          <span>Спринт #14 · Задача 3 из 12</span>
          <span
            className="demo-timer"
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "0.3rem",
            }}
          >
            <img src="/icons/timer-green.svg" alt="" width={13} height={13} />
            <span>04:12</span>
          </span>
        </div>

        <div className="demo-board__grid">
          <div className="demo-side-col">
            <span className="demo-side-label">Похожие</span>
            <div className="demo-sim-card">
              <div>Ошибка входа через SSO</div>
              <div className="demo-sim-card__foot">
                <span>5 SP</span>
                <span style={{ color: "#34d399" }}>91%</span>
              </div>
            </div>
            <div className="demo-sim-card">
              <div>Сброс пароля по e-mail</div>
              <div className="demo-sim-card__foot">
                <span>3 SP</span>
                <span style={{ color: "#34d399" }}>78%</span>
              </div>
            </div>
          </div>

          <div className="demo-task-card">
            <div
              style={{
                display: "flex",
                gap: "0.4rem",
                marginBottom: "0.4rem",
                fontSize: "0.68rem",
              }}
            >
              <span
                style={{
                  background: "#fef2f2",
                  color: "#dc2626",
                  padding: "0.1rem 0.4rem",
                  borderRadius: "4px",
                  fontWeight: 700,
                }}
              >
                High
              </span>
              <span style={{ color: "#71717a", fontFamily: "monospace" }}>
                YT-1482
              </span>
            </div>
            <strong
              style={{
                display: "block",
                fontSize: "0.8125rem",
                marginBottom: "0.35rem",
              }}
            >
              Пользователь не может войти после смены пароля
            </strong>
            <p style={{ margin: 0, color: "#52525b", lineHeight: 1.4 }}>
              После смены пароля в профиле старая сессия не сбрасывается, а
              новый пароль не принимается до перезагрузки страницы.
            </p>
          </div>

          <div className="demo-side-col">
            <span className="demo-side-label">Из истории</span>
            <div className="demo-sim-card">
              <div>Сессия слетает на мобильных</div>
              <div className="demo-sim-card__foot">
                <span>8 SP</span>
                <span style={{ color: "#a1a1aa" }}>74%</span>
              </div>
            </div>
            <div className="demo-sim-card">
              <div>Двухфакторный вход</div>
              <div className="demo-sim-card__foot">
                <span>13 SP</span>
                <span style={{ color: "#a1a1aa" }}>62%</span>
              </div>
            </div>
          </div>
        </div>

        <div className="demo-voters">
          <div style={{ display: "flex", flexWrap: "wrap", gap: "0.35rem" }}>
            <span className="demo-voter-chip">
              <span className="demo-voter-avatar">АС</span>
              <span>Аня</span>
              <span className="demo-voter-score">5</span>
            </span>
            <span className="demo-voter-chip">
              <span className="demo-voter-avatar">БК</span>
              <span>Борис</span>
              <span className="demo-voter-score">8</span>
            </span>
            <span className="demo-voter-chip">
              <span className="demo-voter-avatar">ВП</span>
              <span>Виктор</span>
              <span style={{ color: "#a1a1aa" }}>думает…</span>
            </span>
            <span
              className="demo-voter-chip"
              style={{ border: "1px solid #d9531e" }}
            >
              <span
                className="demo-voter-avatar"
                style={{ background: "#d9531e" }}
              >
                ВЫ
              </span>
              <span>Вы</span>
              <span
                className="demo-voter-score"
                style={{ display: "inline-flex", alignItems: "center" }}
              >
                {selectedCard === "☕" ? (
                  <img
                    src="/icons/coffee.svg"
                    alt="Кофе"
                    width={13}
                    height={13}
                  />
                ) : (
                  selectedCard
                )}
              </span>
            </span>
          </div>
          <span style={{ color: "#a1a1aa" }}>3 из 4 проголосовали</span>
        </div>

        <div className="demo-cards">
          {DEMO_CARDS.map((card) => (
            <button
              key={card}
              type="button"
              onClick={() => setSelectedCard(card)}
              className={
                card === selectedCard
                  ? "demo-card-btn demo-card-btn--active"
                  : "demo-card-btn"
              }
            >
              {card === "☕" ? (
                <img
                  src="/icons/coffee.svg"
                  alt="Кофе"
                  width={14}
                  height={14}
                />
              ) : (
                card
              )}
            </button>
          ))}
        </div>
      </div>

      <p
        style={{
          textAlign: "center",
          fontSize: "0.75rem",
          color: "var(--text-muted)",
          marginTop: "0.625rem",
        }}
      >
        Нажмите на карту — так выглядит голосование
      </p>
    </div>
  );
}
