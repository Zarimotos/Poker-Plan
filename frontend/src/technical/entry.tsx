import { Link } from "react-router";
import { authPath, paths } from "../app/paths";
import { TechnicalPage } from "./common";

export function TechnicalHome() {
  return (
    <TechnicalPage>
      <h1>Planning Poker · T1</h1>
      <ul>
        <li>
          <Link to={paths.sessionList}>Сессии ведущего</Link>
        </li>
        <li>
          <Link to={authPath(paths.t1Login, paths.sessionList)}>
            Вход ведущего
          </Link>
        </li>
        <li>
          <Link to={authPath(paths.t1Register, paths.sessionList)}>
            Регистрация ведущего
          </Link>
        </li>
        <li>
          <Link to={paths.join}>Подключение участника</Link>
        </li>
      </ul>
    </TechnicalPage>
  );
}
