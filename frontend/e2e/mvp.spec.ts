import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { readFile } from "node:fs/promises";

function fixture(name: string) {
  return `fixtures/acceptance/${name}.csv`;
}

async function loseResponse(page: Page, pattern: string, method: string) {
  let lost = 0;
  let arrived = 0;
  const attempts: unknown[] = [];
  await page.route(pattern, async (route) => {
    if (route.request().method() !== method) return route.continue();
    attempts.push(route.request().postDataJSON());
    if (lost > 0) return route.continue();
    const response = await route.fetch();
    arrived = response.status();
    lost++;
    await route.abort("connectionreset");
  });
  return { lost: () => lost, status: () => arrived, attempts };
}

async function join(page: Page, name: string) {
  await page.getByLabel("Отображаемое имя").fill(name);
  await page.getByRole("button", { name: "Подключиться", exact: true }).click();
}

async function vote(page: Page, points: string) {
  await page.getByLabel("Ваш выбор SP").selectOption(points);
  await page.getByRole("button", { name: "Подтвердить голос" }).click();
  await expect(page.getByText(/Ваш голос/)).toContainText(
    `Ваш голос ${points} SP`,
  );
}

async function login(page: Page, email: string, password: string) {
  await page.getByLabel("Электронная почта").fill(email);
  await page.getByLabel("Пароль").fill(password);
  await page.getByRole("button", { name: "Войти", exact: true }).click();
}

async function createHostSession(
  page: Page,
  name: string,
  email: string,
  password: string,
) {
  await page.goto("/");
  await page.getByRole("link", { name: "Вход ведущего" }).click();
  await page.getByRole("link", { name: "Зарегистрироваться" }).click();
  await page.getByLabel(/^Имя/).fill("Ведущий приёмки");
  await page.getByLabel("Электронная почта").fill(email);
  await page.getByLabel("Пароль").fill(password);
  await page.getByRole("button", { name: "Зарегистрироваться" }).click();
  await expect(
    page.getByRole("heading", { name: "Вход ведущего" }),
  ).toBeVisible();
  await login(page, email, password);
  await expect(page).toHaveURL(/\/sessions$/);
  await page.getByRole("link", { name: "Создать сессию", exact: true }).click();
  await page.getByLabel(/^Название/).fill(name);
  await page.getByRole("button", { name: "Создать", exact: true }).click();
  await expect(page.getByRole("heading", { name })).toBeVisible();
}

async function signalr(page: Page) {
  const details = page.locator(".room-diagnostics");
  if ((await details.getAttribute("open")) === null)
    await details.locator("summary").click();
  await expect(page.getByTestId("signalr-state")).toHaveText("connected");
}

test("Host и два Participant проходят MVP от главной через реальный API", async ({
  browser,
  baseURL,
}) => {
  const hostContext = await browser.newContext({
    baseURL,
    acceptDownloads: true,
    viewport: { width: 1440, height: 1000 },
  });
  const firstContext = await browser.newContext({
    baseURL,
    viewport: { width: 1440, height: 1000 },
  });
  const secondContext = await browser.newContext({
    baseURL,
    viewport: { width: 1024, height: 768 },
  });
  const host = await hostContext.newPage();
  const first = await firstContext.newPage();
  const second = await secondContext.newPage();
  const visited: string[] = [];
  for (const page of [host, first, second]) {
    page.on("framenavigated", (frame) => {
      if (frame === page.mainFrame())
        visited.push(new URL(frame.url()).pathname);
    });
  }
  try {
    const name = `Приёмка ${Date.now()}`;
    const email = `acceptance-${Date.now()}@example.test`;
    const password = "test-host-password";
    let dropSocket: (() => void) | undefined;
    let connections = 0;
    await second.routeWebSocket(/\/hubs\/sessions\?/, (socket) => {
      const server = socket.connectToServer();
      connections++;
      dropSocket = () => {
        socket.close({ code: 1012, reason: "Test restart" });
        server.close();
      };
    });

    await createHostSession(host, name, email, password);
    await signalr(host);
    const roomUrl = host.url();
    await host.getByRole("link", { name: "Сессии", exact: true }).click();
    await host.getByRole("link", { name, exact: true }).click();
    await expect(host).toHaveURL(roomUrl);

    const queueFile = host.getByLabel(/Файл CSV/);
    await expect(queueFile).toBeEnabled();
    const upload = host.waitForResponse(
      (response) =>
        response.url().endsWith("/csv/preview") &&
        response.request().method() === "POST",
    );
    await queueFile.setInputFiles(fixture("queue"));
    expect((await upload).status()).toBe(200);
    await host
      .getByRole("combobox", { name: "1. ID", exact: true })
      .selectOption("TASK_ID");
    await host
      .getByRole("combobox", { name: "2. Название", exact: true })
      .selectOption("TITLE");
    await host
      .getByRole("combobox", { name: "3. Описание", exact: true })
      .selectOption("DESCRIPTION");
    await host
      .getByRole("combobox", { name: "4. Итог", exact: true })
      .selectOption("FINAL_SP_TARGET");
    await host
      .getByRole("combobox", { name: "5. Теги", exact: true })
      .selectOption("TAGS");
    const attributeName =
      "Дополнительное название поля для проверки переноса длинных данных";
    await host
      .getByRole("combobox", { name: "7. Контекст", exact: true })
      .selectOption("ATTRIBUTE");
    await host.getByLabel("Название поля для колонки 7").fill(attributeName);
    await host.getByRole("button", { name: "Проверить CSV" }).click();
    await expect(
      host.getByRole("heading", { name: "Предпросмотр импорта" }),
    ).toBeVisible();
    await expect(
      host.getByText("Пригодных строк 2. Отклонено 1."),
    ).toBeVisible();
    await host.reload();
    await expect(
      host.getByRole("heading", { name: "Предпросмотр импорта" }),
    ).toBeVisible();
    await host.getByRole("button", { name: "Подтвердить импорт" }).click();
    await expect(
      host.getByText("Ожидаем начала", { exact: true }),
    ).toBeVisible();
    await expect(host.getByText("PP-1", { exact: true })).toBeVisible();

    const historyFile = host.getByLabel("Исторический CSV", { exact: true });
    await expect(historyFile).toBeEnabled();
    await historyFile.setInputFiles(fixture("history-invalid"));
    await expect(
      host.getByRole("heading", { name: "Отчёт отклонённого файла" }),
    ).toBeVisible();
    await expect(
      host.getByText("Историческая выборка отсутствует."),
    ).toBeVisible();
    await expect(historyFile).toBeEnabled();
    await historyFile.setInputFiles(fixture("history"));
    await expect(
      host.getByText(/строк 4 · принято 3 · отклонено 1/),
    ).toBeVisible();
    const replacement = host.getByLabel("Заменить исторический CSV", {
      exact: true,
    });
    await expect(replacement).toBeEnabled();
    await replacement.setInputFiles(fixture("history-invalid"));
    await expect(
      host.getByRole("heading", { name: "Отчёт отклонённого файла" }),
    ).toBeVisible();
    await expect(
      host.getByText(/историческая выборка отсутствует/i),
    ).toHaveCount(0);
    await expect(
      host.getByText(/строк 4 · принято 3 · отклонено 1/),
    ).toBeVisible();

    const invitation = host.waitForResponse((response) =>
      response.url().endsWith("/invitations"),
    );
    await host.getByRole("button", { name: "Получить приглашение" }).click();
    expect((await invitation).status()).toBe(200);
    const code = await host
      .getByRole("textbox", { name: "Короткий код", exact: true })
      .inputValue();
    const url = await host
      .getByRole("textbox", { name: /Ссылка приглашения/ })
      .inputValue();
    expect(code).toMatch(/^[A-Z]{6}$/);
    expect(new URL(url).origin).toBe(new URL(roomUrl).origin);
    await first.goto("/");
    await first.getByLabel(/^Код сессии/).fill("abc-xyz");
    const invalid = first.waitForResponse((response) =>
      response.url().endsWith("/join/preview"),
    );
    await first
      .getByRole("button", { name: "Присоединиться", exact: true })
      .click();
    expect((await invalid).status()).toBe(404);
    await expect(first.getByLabel(/^Код приглашения/)).toBeEditable();
    await first
      .getByLabel("Код приглашения")
      .fill(code.toLowerCase().replace(/^(.{3})/, "$1-"));
    await first.getByRole("button", { name: "Проверить приглашение" }).click();
    await join(first, "Участник по коду");
    await expect(first).toHaveURL(/\/rooms\//);
    await expect(first.getByRole("heading", { name })).toBeVisible();
    await first.goto(first.url() + "?view=summary");
    await expect(
      first.getByText("Ожидаем начала", { exact: true }),
    ).toBeVisible();
    await expect(first.getByRole("link", { name: "Сессии" })).toHaveCount(0);

    await second.goto(url);
    const joinLoss = await loseResponse(
      second,
      "**/api/v1/sessions/join",
      "POST",
    );
    await join(second, "Участник по ссылке");
    await expect.poll(joinLoss.lost).toBe(1);
    expect(joinLoss.status()).toBe(200);
    await expect(
      second.getByRole("button", { name: "Восстановить подключение" }),
    ).toBeVisible();
    await second.reload();
    await second
      .getByRole("button", { name: "Восстановить подключение" })
      .click();
    await expect(second).toHaveURL(/\/rooms\//);
    await expect(second.getByRole("heading", { name })).toBeVisible();
    expect(joinLoss.attempts).toHaveLength(2);
    expect(joinLoss.attempts[1]).toEqual(joinLoss.attempts[0]);
    for (const page of [host, first, second]) {
      await expect(page.getByText(/Участник по коду · участник/)).toHaveCount(
        1,
      );
      await expect(page.getByText(/Участник по ссылке · участник/)).toHaveCount(
        1,
      );
    }
    await signalr(second);
    const initialConnections = connections;
    dropSocket?.();
    await expect.poll(() => connections).toBeGreaterThan(initialConnections);
    await expect(second.getByTestId("signalr-state")).toHaveText("connected");

    let failedReads = 0;
    await second.route("**/state", async (route) => {
      failedReads++;
      await route.abort("connectionreset");
    });

    await host.getByRole("button", { name: "Начать оценивание" }).click();
    await expect(host).toHaveURL(/\/estimate$/);
    await host.getByRole("button", { name: "Открыть раунд" }).click();
    await expect.poll(() => failedReads).toBeGreaterThanOrEqual(3);
    await expect(
      second.getByRole("heading", { name: "Текущая задача" }),
    ).toHaveCount(0);
    await expect(second.getByTestId("signalr-state")).toHaveText("connected");
    await second.unroute("**/state");
    await expect(
      second.getByRole("heading", { name: "Текущая задача" }),
    ).toBeVisible({ timeout: 25_000 });
    for (const page of [host, first, second]) {
      await expect(
        page.getByRole("heading", { name: "Исторические эталоны" }),
      ).toBeVisible();
      await expect(page.getByText(/H-1 · Выгрузка отчёта в CSV/)).toBeVisible();
      await expect(
        page.getByText(attributeName, { exact: true }),
      ).toBeVisible();
      await expect(
        page.getByText(/^ПроверкаДлинногоНеразрывногоЗначения/),
      ).toBeVisible();
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
      ).toBe(true);
    }
    const zeroLoss = await loseResponse(first, "**/vote", "PUT");
    await vote(first, "0");
    expect(zeroLoss.status()).toBe(200);
    await first.reload();
    await expect(first.getByText(/Ваш голос/)).toContainText("Ваш голос 0 SP");
    await vote(second, "3");
    await vote(host, "2");
    for (const page of [host, first, second]) {
      await expect(
        page.getByRole("heading", { name: "Раскрытые голоса" }),
      ).toHaveCount(0);
      await expect(page.getByText(/Участник по коду · 0 SP/)).toHaveCount(0);
    }
    await host.getByRole("button", { name: "Раскрыть голоса" }).click();
    for (const page of [host, first, second]) {
      await expect(
        page.getByRole("heading", { name: "Раскрытые голоса" }),
      ).toBeVisible();
      await expect(page.getByText("Участник по коду · 0 SP")).toBeVisible();
    }
    await host.getByRole("link", { name: "Частичные итоги" }).click();
    await expect(host).toHaveURL(/\/summary$/);
    await expect(
      host.getByRole("heading", { name: "Частичные итоги" }),
    ).toBeVisible();
    await host.goBack();
    await expect(
      host.getByRole("heading", { name: "Раскрытые голоса" }),
    ).toBeVisible();
    await host.getByRole("link", { name: "Частичные итоги" }).click();
    await host.getByRole("link", { name: "Вернуться к оценке" }).click();
    await expect(host).toHaveURL(/\/estimate$/);
    let releaseOld!: () => void;
    let captureOld!: (status: number) => void;
    const capturedOld = new Promise<number>((resolve) => {
      captureOld = resolve;
    });
    const holdOld = new Promise<void>((resolve) => {
      releaseOld = resolve;
    });
    let delayed = false;
    await first.route("**/state", async (route) => {
      if (delayed) return route.continue();
      delayed = true;
      const response = await route.fetch();
      captureOld(response.status());
      await holdOld;
      await route.fulfill({ response }).catch(() => {});
    });
    await signalr(first);
    await first.getByRole("button", { name: "Обновить комнату" }).click();
    expect(await capturedOld).toBe(200);
    const finalizeLoss = await loseResponse(host, "**/finalize", "POST");
    await host
      .getByRole("combobox", { name: "Итоговый SP", exact: true })
      .selectOption("8");
    await host
      .getByRole("button", { name: "Зафиксировать итоговый SP" })
      .click();
    for (const page of [host, first, second]) {
      await expect(page.getByRole("heading", { name: /PP-2/ })).toBeVisible();

      await expect(page.getByText("Совпадений нет.")).toBeVisible();
      await expect(page.getByText(/H-1 · Выгрузка/)).toHaveCount(0);
      await expect(
        page.getByRole("heading", { name: "Раскрытые голоса" }),
      ).toHaveCount(0);
    }
    releaseOld();
    await first.unroute("**/state");
    await expect(first.getByRole("heading", { name: /PP-2/ })).toBeVisible();
    expect(finalizeLoss.status()).toBe(200);
    await host.unroute("**/finalize");
    await host.getByRole("button", { name: "Открыть раунд" }).click();
    await vote(first, "0.5");
    await host.getByRole("button", { name: "Раскрыть голоса" }).click();
    await host
      .getByRole("combobox", { name: "Итоговый SP", exact: true })
      .selectOption("0");
    await host
      .getByRole("button", { name: "Зафиксировать итоговый SP" })
      .click();
    await host.getByRole("link", { name: "Перейти к итогам" }).click();
    await host.getByRole("button", { name: "Завершить сессию" }).click();
    for (const page of [host, first, second]) {
      await expect(
        page.getByRole("heading", { name: "Итоги сессии" }),
      ).toBeVisible();
      await expect(page.getByText("Оценено 2 из 2. Сумма 8 SP.")).toBeVisible();
    }

    const freshGuest = await secondContext.newPage();
    const closed = freshGuest.waitForResponse((response) =>
      response.url().endsWith("/join/preview"),
    );
    await freshGuest.goto(url);
    expect((await closed).status()).toBe(404);

    const download = host.waitForEvent("download");
    await host.getByRole("button", { name: "Скачать CSV" }).click();
    const saved = await download;
    expect(saved.suggestedFilename()).toMatch(/\.csv$/i);
    const contents = await readFile(await saved.path(), "utf8");
    expect(contents.split(/\r?\n/)).toEqual([
      '"ID","Название","Описание","Итог","Теги","Старые SP","Контекст"',
      '"PP-1","Экспорт, формат CSV","Выгрузка отчёта, колонки и кавычки","8","экспорт;отчёт","13","ПроверкаДлинногоНеразрывногоЗначенияДляПодготовкиИОценкиЗадачВРазныхРазмеровОкнаБраузера"',
      '"PP-2","Квазикристалл «Рубин»","Квазикристалл рубин","0","","3",""',
      '"PP-3","","","8","","0",""',
      "",
    ]);

    await host.getByRole("link", { name: "Сессии", exact: true }).click();
    await host.getByLabel("Фильтр").selectOption("completed");
    await host.getByRole("link", { name, exact: true }).click();
    await expect(
      host.getByRole("heading", { name: "Итоги сессии" }),
    ).toBeVisible();
    await expect(host).toHaveURL(/\/summary\?status=completed$/);
    await host.goto(roomUrl + "/estimate?status=completed");
    await expect(host).toHaveURL(/\/summary\?status=completed$/);
    await host.getByRole("link", { name: "Сессии", exact: true }).click();
    await expect(host.getByLabel("Фильтр")).toHaveValue("completed");
    await host.getByRole("link", { name, exact: true }).click();
    const exportedAgain = host.waitForEvent("download");
    await host.getByRole("button", { name: "Скачать CSV" }).click();
    expect(await readFile(await (await exportedAgain).path(), "utf8")).toEqual(
      contents,
    );

    let refreshes = 0;
    await host.route("**/auth/refresh", async (route) => {
      refreshes++;
      await route.continue();
    });
    await host.evaluate(() => {
      const key = "planning-poker.host-auth.v1";
      const stored = JSON.parse(sessionStorage.getItem(key) ?? "{}");
      sessionStorage.setItem(
        key,
        JSON.stringify({ ...stored, expiresAt: Date.now() - 1 }),
      );
    });
    await host.reload();
    await expect(
      host.getByRole("heading", { name: "Итоги сессии" }),
    ).toBeVisible();
    expect(refreshes).toBe(1);

    // A duplicated tab can inherit a copy of the same single-use refresh token.
    const clonedStorage = await host.evaluate(() => {
      const key = "planning-poker.host-auth.v1";
      const stored = JSON.parse(sessionStorage.getItem(key) ?? "{}");
      const expired = JSON.stringify({ ...stored, expiresAt: Date.now() - 1 });
      sessionStorage.setItem(key, expired);
      return { key, expired };
    });
    const duplicate = await hostContext.newPage();
    await duplicate.addInitScript(({ key, expired }) => {
      sessionStorage.setItem(key, expired);
    }, clonedStorage);
    await duplicate.goto(roomUrl);
    await expect(
      duplicate.getByRole("heading", { name: "Итоги сессии" }),
    ).toBeVisible();
    await host.reload();
    await expect(
      host.getByRole("heading", { name: "Вход ведущего" }),
    ).toBeVisible();
    const returnTo = new URL(host.url()).searchParams.get("returnTo");
    expect(returnTo).toBe(
      new URL(roomUrl).pathname + "/summary?status=completed",
    );
    await host.getByLabel("Электронная почта").fill(email);
    await host.getByLabel("Пароль").fill(password);
    await host.getByRole("button", { name: "Войти", exact: true }).click();
    await expect(
      host.getByRole("heading", { name: "Итоги сессии" }),
    ).toBeVisible();
    expect(visited.every((path) => !path.startsWith("/t1"))).toBe(true);
    for (const page of [host, first, second]) {
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
      ).toBe(true);
    }
  } catch (error) {
    const view = await host
      .locator("main")
      .ariaSnapshot({ timeout: 1_000 })
      .catch(() => "");
    await test.info().attach("Host view", {
      body: view
        .replace(/[a-f0-9]{32}/gi, "[invite]")
        .replace(/(textbox "Короткий код"): .*/g, "$1: [code]"),
      contentType: "text/plain",
    });
    throw error;
  } finally {
    await Promise.all([
      hostContext.close(),
      firstContext.close(),
      secondContext.close(),
    ]);
  }
});

test("Лобби заменяет и удаляет историю до старта, оценка доступна без выборки", async ({
  page,
}) => {
  const stamp = Date.now();
  const name = `Проверка истории ${stamp}`;
  const email = `history-${stamp}@example.test`;
  const password = "test-host-password";
  await createHostSession(page, name, email, password);
  const lobby = page.url();
  await page.getByRole("link", { name: "Посмотреть итоги" }).click();
  await expect(page).toHaveURL(lobby + "/summary");
  await page.getByRole("link", { name: "В лобби" }).click();
  await expect(page).toHaveURL(lobby);
  const history = page.getByLabel("Исторический CSV", { exact: true });
  await expect(history).toBeEnabled();
  await history.setInputFiles(fixture("history"));
  await expect(
    page.getByText(/строк 4 · принято 3 · отклонено 1/),
  ).toBeVisible();
  const secondHost = await page.context().newPage();
  await secondHost.goto("/sessions/?status=completed");
  await expect(
    secondHost.getByRole("heading", { name: "Вход ведущего" }),
  ).toBeVisible();
  await login(secondHost, email, password);
  await expect(secondHost).toHaveURL(/\/sessions\?status=completed$/);
  await expect(secondHost.getByLabel("Фильтр")).toHaveValue("completed");
  await secondHost.getByLabel("Фильтр").selectOption("active");
  await secondHost.getByRole("link", { name, exact: true }).click();
  const replacement = secondHost.getByLabel("Заменить исторический CSV", {
    exact: true,
  });
  await expect(replacement).toBeEnabled();
  await replacement.setInputFiles(fixture("history-unrelated"));
  await expect(
    secondHost.getByText(/строк 2 · принято 2 · отклонено 0/),
  ).toBeVisible();
  await page.getByRole("button", { name: "Обновить отчёт" }).click();
  await expect(
    page.getByText(/строк 2 · принято 2 · отклонено 0/),
  ).toBeVisible();
  await secondHost.getByRole("button", { name: "Удалить выборку" }).click();
  await expect(
    secondHost.getByText("Историческая выборка отсутствует."),
  ).toBeVisible();
  await page.getByRole("button", { name: "Обновить отчёт" }).click();
  await expect(
    page.getByText("Историческая выборка отсутствует."),
  ).toBeVisible();
  const legacyRoom = new URL(secondHost.url());
  await secondHost.goto("/t1" + legacyRoom.pathname + legacyRoom.search);
  await expect(secondHost).toHaveURL(legacyRoom.href);
  await secondHost.close();

  const queue = page.getByLabel(/Файл CSV/);
  await expect(queue).toBeEnabled();
  await queue.setInputFiles(fixture("queue-partial"));
  await page
    .getByRole("combobox", { name: "1. id", exact: true })
    .selectOption("TASK_ID");
  await page
    .getByRole("combobox", { name: "2. title", exact: true })
    .selectOption("TITLE");
  await page
    .getByRole("combobox", { name: "3. final", exact: true })
    .selectOption("FINAL_SP_TARGET");
  await page.getByRole("button", { name: "Проверить CSV" }).click();
  await expect(page.getByText("Пригодных строк 2. Отклонено 1.")).toBeVisible();
  await page.getByRole("button", { name: "Подтвердить импорт" }).click();
  await page.getByRole("button", { name: "Начать оценивание" }).click();
  const similar = page
    .getByRole("heading", { name: "Исторические эталоны", exact: true })
    .locator("..");
  await expect(
    similar.getByText("Историческая выборка отсутствует."),
  ).toBeVisible();
  await expect(history).toHaveCount(0);
  await expect(
    page.getByText("Историческая выборка зафиксирована с началом оценки."),
  ).toBeVisible();
  await page.getByRole("button", { name: "Открыть раунд" }).click();
  await vote(page, "0.5");
});
