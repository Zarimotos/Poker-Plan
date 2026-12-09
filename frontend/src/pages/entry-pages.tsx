import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { paths } from "../app/paths";
import { HeroDemoBoard } from "./landing/HeroDemoBoard";
import { LandingSections } from "./landing/LandingSections";

export { JoinPage } from "./auth/JoinPage";
export { LoginPage } from "./auth/LoginPage";
export { RegisterPage } from "./auth/RegisterPage";

export function HomePage() {
  const navigate = useNavigate();
  const [inviteCode, setInviteCode] = useState("");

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
          <h1 className="landing-hero__title" style={{ marginTop: 0 }}>
            Оценивайте задачи командой — с опорой на прошлый опыт
          </h1>
          <p className="landing-hero__desc">
            Ведущий создаёт сессию и делится ссылкой. Команда голосует картами
            story points, а рядом с задачей появляются похожие задачи, которые
            вы уже оценивали.
          </p>

          <Link to={paths.newSession} className="btn btn--primary btn--full">
            <span>Создать сессию</span>
            <img
              src="/icons/arrow-right.svg"
              alt=""
              width={16}
              height={16}
              style={{ display: "block" }}
            />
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

        <HeroDemoBoard />
      </section>

      <LandingSections />

      <footer className="app-footer">
        <div className="app-footer__inner">
          <span className="app-brand" style={{ fontSize: "0.9375rem" }}>
            <img src="/logo.svg" alt="" width={22} height={22} />
            <span>Planning Poker</span>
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
