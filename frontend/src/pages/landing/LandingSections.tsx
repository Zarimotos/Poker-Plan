import { useState } from "react";
import { Link } from "react-router";
import { paths } from "../../app/paths";

export function LandingSections() {
  const [showHistoryHints, setShowHistoryHints] = useState(true);

  return (
    <>
      <section className="landing-features">
        <div className="feature-pill">
          <span className="feature-pill__icon">
            <img src="/icons/user.svg" alt="" width={16} height={16} />
          </span>
          <span>Гостевой вход по приглашению и имени</span>
        </div>
        <div className="feature-pill">
          <span className="feature-pill__icon">
            <img src="/icons/file-text.svg" alt="" width={16} height={16} />
          </span>
          <span>Задачи вручную или из CSV</span>
        </div>
        <div className="feature-pill">
          <span className="feature-pill__icon">
            <img src="/icons/list.svg" alt="" width={16} height={16} />
          </span>
          <span>Подсказки из истории оценок</span>
        </div>
        <div className="feature-pill">
          <span className="feature-pill__icon">
            <img src="/icons/download.svg" alt="" width={16} height={16} />
          </span>
          <span>Экспорт итогов в CSV</span>
        </div>
      </section>

      <section id="how-it-works" className="landing-section">
        <div className="section-eyebrow">Как это работает</div>
        <h2 className="section-heading">
          От списка задач до итоговых оценок — за четыре шага
        </h2>

        <div className="steps-grid" style={{ marginTop: "1.5rem" }}>
          <div className="step-card">
            <div className="step-card__num">1</div>
            <h3 className="step-card__title">Создайте сессию</h3>
            <p className="step-card__text">
              Войдите как ведущий и задайте название сессии.
            </p>
          </div>
          <div className="step-card">
            <div className="step-card__num">2</div>
            <h3 className="step-card__title">Добавьте задачи</h3>
            <p className="step-card__text">
              Импортируйте CSV и назначьте колонки или начните без файла и
              добавляйте задачи вручную.
            </p>
          </div>
          <div className="step-card">
            <div className="step-card__num">3</div>
            <h3 className="step-card__title">Позовите команду</h3>
            <p className="step-card__text">
              Отправьте ссылку или код. Каждый видит, кто уже проголосовал, а
              кто ещё думает.
            </p>
          </div>
          <div className="step-card">
            <div className="step-card__num step-card__num--accent">4</div>
            <h3 className="step-card__title">Обсудите и зафиксируйте</h3>
            <p className="step-card__text">
              Ведущий раскрывает голоса и фиксирует итоговый SP. После
              завершения сессии итоговые оценки можно скачать в CSV.
            </p>
          </div>
        </div>
      </section>
      <section id="history-hints" className="landing-section split-section">
        <div>
          <div className="section-eyebrow">Подсказки из истории</div>
          <h2 className="section-heading">Опирайтесь на прошлые оценки</h2>
          <p className="section-lead">
            Ведущий может загрузить CSV с предыдущими оценками. Во время раунда
            система ищет в этой истории задачи, похожие по заголовку, описанию и
            тегам.
          </p>
          <ul className="check-list">
            <li>
              <img src="/icons/check.svg" alt="" width={16} height={16} />
              <span>До пяти похожих задач с оценками в SP</span>
            </li>
            <li>
              <img src="/icons/check.svg" alt="" width={16} height={16} />
              <span>Ссылка на исходную задачу, если она есть в истории</span>
            </li>
          </ul>
        </div>

        <div className="history-box">
          <div className="history-box__head">
            <span>Пример похожих задач</span>
            <button
              type="button"
              onClick={() => setShowHistoryHints((prev) => !prev)}
              className="btn btn--ghost"
              style={{ fontSize: "0.75rem", padding: "0.25rem 0.5rem" }}
            >
              {showHistoryHints ? "Скрыть пример" : "Показать пример"}
            </button>
          </div>

          {showHistoryHints ? (
            <div>
              <div className="history-row">
                <div className="history-sp">5</div>
                <div style={{ flex: 1 }}>
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      fontSize: "0.8125rem",
                      fontWeight: 700,
                    }}
                  >
                    <span>Ошибка входа через SSO после обновления</span>
                  </div>
                  <p
                    style={{
                      margin: "0.2rem 0",
                      fontSize: "0.75rem",
                      color: "var(--text-secondary)",
                    }}
                  >
                    Токен не обновлялся при смене учётных данных, помогал только
                    выход со всех устройств.
                  </p>
                  <span
                    style={{
                      fontSize: "0.7rem",
                      color: "var(--primary)",
                      fontFamily: "monospace",
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "0.25rem",
                    }}
                  >
                    <img src="/icons/link.svg" alt="" width={11} height={11} />{" "}
                    YT-1412
                  </span>
                </div>
              </div>

              <div className="history-row">
                <div className="history-sp">3</div>
                <div style={{ flex: 1 }}>
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      fontSize: "0.8125rem",
                      fontWeight: 700,
                    }}
                  >
                    <span>Сброс пароля по e-mail</span>
                  </div>
                  <p
                    style={{
                      margin: "0.2rem 0",
                      fontSize: "0.75rem",
                      color: "var(--text-secondary)",
                    }}
                  >
                    Ссылка из письма вела на устаревшую форму, поправили роут и
                    срок жизни токена.
                  </p>
                  <span
                    style={{
                      fontSize: "0.7rem",
                      color: "var(--primary)",
                      fontFamily: "monospace",
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "0.25rem",
                    }}
                  >
                    <img src="/icons/link.svg" alt="" width={11} height={11} />{" "}
                    YT-1389
                  </span>
                </div>
              </div>

              <div className="history-row">
                <div className="history-sp">8</div>
                <div style={{ flex: 1 }}>
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      fontSize: "0.8125rem",
                      fontWeight: 700,
                    }}
                  >
                    <span>Сессия слетает на мобильных</span>
                  </div>
                  <p
                    style={{
                      margin: "0.2rem 0",
                      fontSize: "0.75rem",
                      color: "var(--text-secondary)",
                    }}
                  >
                    Cookie с атрибутом SameSite не сохранялись в Safari на iOS
                    при переходе по внешней ссылке.
                  </p>
                  <span
                    style={{
                      fontSize: "0.7rem",
                      color: "var(--primary)",
                      fontFamily: "monospace",
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "0.25rem",
                    }}
                  >
                    <img src="/icons/link.svg" alt="" width={11} height={11} />{" "}
                    YT-1341
                  </span>
                </div>
              </div>
            </div>
          ) : (
            <p
              className="form-hint"
              style={{ textAlign: "center", padding: "1.5rem 0" }}
            >
              Пример скрыт
            </p>
          )}
        </div>
      </section>
      <section id="discussion" className="landing-section">
        <div className="section-eyebrow">Обсуждение</div>
        <h2 className="section-heading">Расхождения видны сразу</h2>
        <p className="section-lead">
          После раскрытия команда видит оценки участников, среднее, минимум и
          максимум. Ведущий фиксирует итог после обсуждения.
        </p>

        <div
          className="discussion-grid"
          role="group"
          aria-label="Пример раскрытых голосов"
        >
          <div className="chart-card">
            <div style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem" }}>
              <span className="badge badge--pill">
                <strong>8</strong> Аня
              </span>
              <span className="badge badge--primary">
                <strong>8</strong> Борис
              </span>
              <span className="badge badge--pill">
                <strong>5</strong> Виктор
              </span>
              <span className="badge badge--pill">
                <strong>5</strong> Ведущий
              </span>
            </div>

            <div className="chart-bars">
              <div className="chart-col">
                <span>1</span>
              </div>
              <div className="chart-col">
                <span>2</span>
              </div>
              <div className="chart-col">
                <span>3</span>
              </div>
              <div className="chart-col">
                <div className="chart-bar" style={{ height: "72px" }}>
                  2
                </div>
                <span>5</span>
              </div>
              <div className="chart-col">
                <div
                  className="chart-bar chart-bar--accent"
                  style={{ height: "72px" }}
                >
                  2
                </div>
                <span>8</span>
              </div>
              <div className="chart-col">
                <span>13</span>
              </div>
            </div>
          </div>

          <div className="stats-dark-card">
            <div className="stats-dark-grid">
              <div className="stat-tile">
                <div className="stat-tile__label">Голосов</div>
                <div className="stat-tile__val">4</div>
              </div>
              <div className="stat-tile">
                <div className="stat-tile__label">Среднее</div>
                <div className="stat-tile__val">6,5</div>
              </div>
              <div className="stat-tile">
                <div className="stat-tile__label">Минимум</div>
                <div className="stat-tile__val">5</div>
              </div>
              <div className="stat-tile">
                <div className="stat-tile__label">Максимум</div>
                <div className="stat-tile__val">8</div>
              </div>
            </div>

            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: "0.75rem",
                marginTop: "0.25rem",
              }}
            >
              <div
                style={{
                  background: "#27272a",
                  padding: "0.55rem 0.875rem",
                  borderRadius: "10px",
                  fontWeight: 700,
                  flex: 1,
                }}
              >
                Итоговый SP · 5
              </div>
              <Link
                to={paths.newSession}
                state={{ appReturnTo: paths.home }}
                className="btn btn--primary"
              >
                Создать сессию
              </Link>
            </div>
          </div>
        </div>
      </section>

      <section className="cta-banner">
        <div>
          <h2 className="cta-banner__title">Следующее планирование — здесь</h2>
          <p className="cta-banner__sub">
            Создайте сессию и отправьте приглашение команде
          </p>
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: "0.75rem" }}>
          <Link
            to={paths.newSession}
            state={{ appReturnTo: paths.home }}
            className="btn btn--primary"
          >
            Создать сессию
          </Link>
          <Link
            to={paths.join}
            className="btn"
            style={{
              background: "transparent",
              borderColor: "#52525b",
              color: "#ffffff",
            }}
          >
            У меня есть код
          </Link>
        </div>
      </section>
    </>
  );
}
