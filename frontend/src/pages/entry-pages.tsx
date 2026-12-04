import { useState } from "react";
import { useForm } from "react-hook-form";
import {
  Link,
  Navigate,
  useLocation,
  useNavigate,
  useParams,
  useSearchParams,
} from "react-router";
import { authPath, paths, safeHostReturnTo } from "../app/paths";
import { HostProfileRecovery } from "../app/protected-route";
import { useAppReturn } from "../app/useAppReturn";
import { useAuth } from "../hooks/auth/useAuth";
import type { LoginInput, RegisterInput } from "../hooks/auth/useAuth";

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

export function HomePage() {
  const navigate = useNavigate();
  const [inviteCode, setInviteCode] = useState("");
  const [selectedCard, setSelectedCard] = useState("5");
  const [showHistoryHints, setShowHistoryHints] = useState(true);

  const handleCodeChange = (raw: string) => {
    const clean = raw
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, "")
      .slice(0, 6);
    setInviteCode(
      clean.length > 3 ? `${clean.slice(0, 3)}-${clean.slice(3)}` : clean,
    );
  };

  const handleJoinSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = inviteCode.trim();
    void navigate(
      clean ? `${paths.join}/${encodeURIComponent(clean)}` : paths.join,
    );
  };

  return (
    <main className="page-container">
      <section className="landing-hero">
        <div>
          <span className="badge badge--pill">
            <img src="/icons/AI.svg" alt="" width={14} height={14} />
            <span>Покер планирования с подсказками из истории</span>
          </span>
          <h1 className="landing-hero__title">
            Оценивайте задачи командой — с опорой на прошлый опыт
          </h1>
          <p className="landing-hero__desc">
            Ведущий создаёт сессию и делится ссылкой. Команда голосует картами
            story points, а рядом с задачей появляются похожие задачи, которые
            вы уже оценивали.
          </p>

          <Link
            to={paths.newSession}
            state={{ appReturnTo: paths.home }}
            className="btn btn--primary btn--full"
          >
            Создать сессию →
          </Link>

          <div className="divider-text">или войдите по коду</div>

          <form onSubmit={handleJoinSubmit}>
            <label className="form-field" style={{ fontSize: "0.8125rem" }}>
              Код сессии
              <div className="join-inline">
                <input
                  type="text"
                  className="join-inline__input"
                  placeholder="XXX-XXX"
                  value={inviteCode}
                  onChange={(e) => handleCodeChange(e.target.value)}
                />
                <button type="submit" className="btn btn--secondary">
                  Присоединиться
                </button>
              </div>
              <span className="form-hint">
                6 символов: латинские буквы и цифры. Код даёт ведущий.
              </span>
            </label>
          </form>
        </div>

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
                <img
                  src="/icons/timer-green.svg"
                  alt=""
                  width={13}
                  height={13}
                />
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
              <div
                style={{ display: "flex", flexWrap: "wrap", gap: "0.35rem" }}
              >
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
      </section>

      <section className="landing-features">
        <div className="feature-pill">
          <span className="feature-pill__icon">
            <img src="/icons/user.svg" alt="" width={16} height={16} />
          </span>
          <span>Без регистрации — только ссылка и имя</span>
        </div>
        <div className="feature-pill">
          <span className="feature-pill__icon">
            <img src="/icons/file-text.svg" alt="" width={16} height={16} />
          </span>
          <span>Задачи из CSV или YouTrack</span>
        </div>
        <div className="feature-pill">
          <span className="feature-pill__icon">
            <img src="/icons/timer.svg" alt="" width={16} height={16} />
          </span>
          <span>Таймер раунда с продлением</span>
        </div>
        <div className="feature-pill">
          <span className="feature-pill__icon">
            <img src="/icons/download.svg" alt="" width={16} height={16} />
          </span>
          <span>Итоги в CSV и обратно в YouTrack</span>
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
              Название спринта, шкала оценок — Фибоначчи, 1–10 или размеры
              футболок — и таймер раунда.
            </p>
          </div>
          <div className="step-card">
            <div className="step-card__num">2</div>
            <h3 className="step-card__title">Загрузите задачи</h3>
            <p className="step-card__text">
              CSV по шаблону или задачи из YouTrack. Новую задачу можно добавить
              прямо во время сессии.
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
              Медиана и разброс подскажут расхождения. Ведущий выбирает итог —
              результаты уходят в CSV или YouTrack.
            </p>
          </div>
        </div>
      </section>
      <section id="history-hints" className="landing-section split-section">
        <div>
          <div className="section-eyebrow">Подсказки из истории</div>
          <h2 className="section-heading">Подсказка, а не готовый ответ</h2>
          <p className="section-lead">
            Как только задача появляется на экране, система ищет среди уже
            оценённых задач похожие по смыслу — даже если в них нет ни одного
            общего слова.
          </p>
          <ul className="check-list">
            <li>
              <span className="check-list__mark">✓</span>
              <span>3–5 похожих задач с оценкой в SP и процентом сходства</span>
            </li>
            <li>
              <span className="check-list__mark">✓</span>
              <span>Ссылка на исходную задачу, чтобы вспомнить детали</span>
            </li>
            <li>
              <span className="check-list__mark">✓</span>
              <span>Подсказки можно скрыть, чтобы сначала оценить вслепую</span>
            </li>
          </ul>
        </div>

        <div className="history-box">
          <div className="history-box__head">
            <span>Похожие задачи из истории</span>
            <button
              type="button"
              onClick={() => setShowHistoryHints((prev) => !prev)}
              className="btn btn--ghost"
              style={{ fontSize: "0.75rem", padding: "0.25rem 0.5rem" }}
            >
              {showHistoryHints ? "Скрыть подсказки" : "Показать подсказки"}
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
                    <span style={{ color: "#10b981" }}>91%</span>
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
                    }}
                  >
                    YT-1412 ↗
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
                    <span style={{ color: "#10b981" }}>78%</span>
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
                    }}
                  >
                    YT-1389 ↗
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
                    <span style={{ color: "var(--text-muted)" }}>74%</span>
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
                    }}
                  >
                    YT-1341 ↗
                  </span>
                </div>
              </div>
            </div>
          ) : (
            <p
              className="form-hint"
              style={{ textAlign: "center", padding: "1.5rem 0" }}
            >
              Подсказки скрыты — команда оценивает задачу вслепую
            </p>
          )}
        </div>
      </section>

      <section id="discussion" className="landing-section">
        <div className="section-eyebrow">Обсуждение</div>
        <h2 className="section-heading">Расхождения видны сразу</h2>
        <p className="section-lead">
          Когда все проголосовали или вышло время, карты открываются. Среднее,
          медиана и разброс подскажут, кому стоит объяснить свою оценку.
        </p>

        <div className="discussion-grid">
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
                  style={{ height: "42px" }}
                >
                  1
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
                <div className="stat-tile__label">Медиана</div>
                <div className="stat-tile__val">5</div>
              </div>
              <div className="stat-tile">
                <div className="stat-tile__label">Среднее</div>
                <div className="stat-tile__val">5,75</div>
              </div>
              <div className="stat-tile">
                <div className="stat-tile__label">Min / Max</div>
                <div className="stat-tile__val">5 / 8</div>
              </div>
              <div className="stat-tile">
                <div className="stat-tile__label">Разброс</div>
                <div className="stat-tile__val">3</div>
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
                5 SP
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
            Создайте сессию за минуту и отправьте ссылку команде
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

      <footer className="app-footer">
        <div className="app-footer__inner">
          <span className="app-brand" style={{ fontSize: "0.9375rem" }}>
            <img src="/logo.svg" alt="" width={22} height={22} />
            <span>Planning Poker AI</span>
          </span>
          <a
            href="https://github.com/Zarimotos/Poker-Plan"
            target="_blank"
            rel="noreferrer"
            style={{ color: "var(--text-muted)" }}
          >
            github.com/Zarimotos/Poker-Plan
          </a>
        </div>
      </footer>
    </main>
  );
}

export function LoginPage() {
  const auth = useAuth();
  const { state } = useLocation();
  const { register, handleSubmit } = useForm<LoginInput>();
  const [params] = useSearchParams();
  const [showPassword, setShowPassword] = useState(false);
  const returnTo = safeHostReturnTo(params.get("returnTo"));

  if (auth.status === "checking" || auth.status === "unavailable")
    return <HostProfileRecovery />;
  if (auth.status === "authenticated")
    return <Navigate replace to={returnTo} state={state} />;

  const submit = handleSubmit(async (values) => {
    await auth.login(values).catch(() => {});
  });

  return (
    <main className="page-container page-container--narrow">
      <div className="card">
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "0.5rem",
            marginBottom: "1rem",
          }}
        >
          <img src="/logo.svg" alt="" width={24} height={24} />
          <span className="badge badge--primary">Кабинет ведущего</span>
        </div>

        <h1 className="page-title">Вход ведущего</h1>
        <p className="page-subtitle">
          Войдите в аккаунт, чтобы создать сессию, загрузить задачи и провести
          оценку.
        </p>

        <form onSubmit={(event) => void submit(event)}>
          <fieldset
            className="form-fieldset"
            disabled={auth.loginState.isPending}
          >
            <label className="form-field">
              Электронная почта
              <input
                className="form-input"
                type="email"
                autoComplete="email"
                placeholder="host@company.ru"
                required
                {...register("email")}
              />
            </label>
            <label className="form-field">
              Пароль
              <div className="password-wrap">
                <input
                  className="form-input"
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  placeholder="Введите пароль"
                  required
                  {...register("password")}
                />
                <button
                  type="button"
                  className="password-toggle"
                  onClick={() => setShowPassword((prev) => !prev)}
                >
                  {showPassword ? "Скрыть" : "Показать"}
                </button>
              </div>
            </label>
            <button
              type="submit"
              className="btn btn--primary btn--full"
              style={{ marginTop: "0.25rem" }}
            >
              Войти
            </button>
          </fieldset>
        </form>

        {auth.loginState.error && (
          <p role="alert" className="alert alert--error">
            {auth.loginState.error.message}
          </p>
        )}

        <div className="auth-footer">
          Ещё нет аккаунта ведущего?{" "}
          <Link
            to={authPath(paths.register, returnTo)}
            state={{ appReturnTo: authPath(paths.login, returnTo) }}
          >
            Зарегистрироваться
          </Link>
        </div>
      </div>
    </main>
  );
}

export function RegisterPage() {
  const auth = useAuth();
  const { register, handleSubmit } = useForm<RegisterInput>();
  const [params] = useSearchParams();
  const [showPassword, setShowPassword] = useState(false);
  const returnTo = safeHostReturnTo(params.get("returnTo"));
  const returnToLogin = useAppReturn(authPath(paths.login, returnTo));

  if (auth.status === "checking" || auth.status === "unavailable")
    return <HostProfileRecovery />;
  if (auth.status === "authenticated")
    return <Navigate replace to={returnTo} />;

  const submit = handleSubmit(async (values) => {
    try {
      await auth.register(values);
      void returnToLogin.go();
    } catch {
      // The hook exposes the error for the form.
    }
  });

  return (
    <main className="page-container page-container--narrow">
      <div className="card">
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "0.5rem",
            marginBottom: "1rem",
          }}
        >
          <img src="/logo.svg" alt="" width={24} height={24} />
          <span className="badge badge--primary">Регистрация Host</span>
        </div>

        <h1 className="page-title">Регистрация ведущего</h1>
        <p className="page-subtitle">
          Аккаунт нужен только ведущему сессии. Участники подключаются по коду
          без регистрации.
        </p>

        <form onSubmit={(event) => void submit(event)}>
          <fieldset
            className="form-fieldset"
            disabled={auth.registerState.isPending}
          >
            <label className="form-field">
              Имя
              <input
                className="form-input"
                autoComplete="name"
                placeholder="Орлова Мария"
                required
                maxLength={100}
                {...register("displayName")}
              />
              <span className="form-hint">
                Так ваше имя отобразится для участников в лобби
              </span>
            </label>
            <label className="form-field">
              Электронная почта
              <input
                className="form-input"
                type="email"
                autoComplete="email"
                placeholder="host@company.ru"
                required
                {...register("email")}
              />
            </label>
            <label className="form-field">
              Пароль
              <div className="password-wrap">
                <input
                  className="form-input"
                  type={showPassword ? "text" : "password"}
                  autoComplete="new-password"
                  placeholder="Минимум 8 символов"
                  required
                  minLength={8}
                  maxLength={128}
                  {...register("password")}
                />
                <button
                  type="button"
                  className="password-toggle"
                  onClick={() => setShowPassword((prev) => !prev)}
                >
                  {showPassword ? "Скрыть" : "Показать"}
                </button>
              </div>
            </label>
            <button
              type="submit"
              className="btn btn--primary btn--full"
              style={{ marginTop: "0.25rem" }}
            >
              Зарегистрироваться
            </button>
          </fieldset>
        </form>

        {auth.registerState.error && (
          <p role="alert" className="alert alert--error">
            {auth.registerState.error.message}
          </p>
        )}

        <div className="auth-footer">
          Уже есть аккаунт? <Link {...returnToLogin.linkProps}>Войти</Link>
        </div>
      </div>
    </main>
  );
}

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
