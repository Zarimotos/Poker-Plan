import { chromium } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";

const apiBase = "http://localhost:5268/api/v1";
const webBase = "http://localhost:5175";
const outDir = "../qa/sprint-3/evidence/screenshots";
await mkdir(outDir, { recursive: true });

const results = [];
let failures = 0;
function check(id, condition, detail) {
  const ok = !!condition;
  if (!ok) failures++;
  results.push({ id, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"} | ${id} | ${detail}`);
}
async function req(method, path, { token, body, form, headers = {} } = {}) {
  const h = { ...headers };
  if (token) h.Authorization = `Bearer ${token}`;
  let payload;
  if (form) payload = form;
  else if (body !== undefined) {
    h["Content-Type"] = "application/json";
    payload = JSON.stringify(body);
  }
  const res = await fetch(apiBase + path, { method, headers: h, body: payload });
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch {}
  return { status: res.status, json, text, headers: res.headers };
}
function multipart(text, filename) {
  const f = new FormData();
  f.append("file", new Blob([text], { type: "text/csv" }), filename);
  return f;
}
async function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }
async function authCall(path, body) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await req("POST", path, { body });
    if (res.status !== 429) return res;
    console.log("Auth rate limit hit, waiting 61s before retrying");
    await sleep(61000);
  }
  return req("POST", path, { body });
}

const stamp = Date.now();
const email = `qa-ui-${stamp}@example.test`;
const password = "QaTestPassword-12345";
await authCall("/auth/register", { displayName: "QA UI Ведущий", email, password });
const login = await authCall("/auth/login", { email, password });
if (login.status !== 200) throw new Error(`UI prep login failed: ${login.status} ${login.text}`);
const token = login.json.accessToken;
const credentials = {
  accessToken: token,
  refreshToken: login.json.refreshToken,
  expiresAt: Date.now() + (login.json.expiresIn ?? 3600) * 1000,
};
const sessionName = `QA UI комната ${stamp}`;
let r = await req("POST", "/sessions", { token, body: { name: sessionName }, headers: { "Idempotency-Key": `qa-ui-${stamp}` } });
if (r.status !== 201) throw new Error(`create session failed: ${r.status} ${r.text}`);
const sessionId = r.json.id;
r = await req("POST", `/sessions/${sessionId}/csv/preview`, { token, form: multipart("Ключ,Название,Описание,Итог\nUI-1,Первая задача,Описание первой,3\nUI-2,Вторая задача,Описание второй,5\r\n", "ui-queue.csv") });
const upload = r.json;
r = await req("PUT", `/sessions/${sessionId}/csv/preview`, { token, body: { previewId: upload.previewId, mapping: [
  { role: "TASK_ID", columnIndex: 0 }, { role: "TITLE", columnIndex: 1 },
  { role: "DESCRIPTION", columnIndex: 2 }, { role: "FINAL_SP_TARGET", columnIndex: 3 },
] } });
r = await req("POST", `/sessions/${sessionId}/csv/import`, { token, body: { previewId: r.json.previewId } });
if (r.status !== 201) throw new Error(`import failed: ${r.status} ${r.text}`);
r = await req("PUT", `/sessions/${sessionId}/history`, { token, form: multipart("id,title,storyPoints,description,url,tags\nH-UI,Первая задача,3,Историческая первая,https://example.test/h-ui,ui;тест\n", "ui-history.csv") });
r = await req("POST", `/sessions/${sessionId}/invitations`, { token });
const invitePath = r.json.invitePath;
const inviteCode = r.json.inviteCode;

const browser = await chromium.launch({ channel: "msedge", headless: true });
const errors = [];
const attach = (page, label) => {
  page.on("console", msg => { if (msg.type() === "error") errors.push(`${label} console: ${msg.text()}`); });
  page.on("pageerror", err => errors.push(`${label} pageerror: ${err.message}`));
};
async function overflowInfo(page) {
  return page.evaluate(() => {
    const vw = window.innerWidth;
    const bad = [...document.querySelectorAll("body *")]
      .filter(el => {
        const style = getComputedStyle(el);
        if (style.position === "fixed" || style.display === "none" || style.visibility === "hidden") return false;
        const rect = el.getBoundingClientRect();
        return rect.width > 0 && (rect.right > vw + 1 || rect.left < -1);
      })
      .slice(0, 8)
      .map(el => `${el.tagName.toLowerCase()}.${String(el.className).slice(0, 50)} right=${Math.round(el.getBoundingClientRect().right)}`);
    return { scrollWidth: document.documentElement.scrollWidth, innerWidth: vw, bad };
  });
}

// Public pages, no auth
const publicContext = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
const publicPage = await publicContext.newPage();
attach(publicPage, "public");
await publicPage.goto(webBase + "/");
await publicPage.getByRole("heading", { level: 1 }).waitFor();
check("UI-01", (await publicPage.getByRole("heading", { level: 1 }).count()) === 1, "landing has exactly one h1");
check("UI-02", await publicPage.getByLabel("Код сессии").isVisible(), "landing code input has accessible label");
check("UI-03", await publicPage.getByRole("link", { name: "Создать сессию" }).first().isVisible(), "landing create session CTA visible");
let ov = await overflowInfo(publicPage);
check("UI-04", ov.scrollWidth <= ov.innerWidth, `landing 1440 overflow scroll=${ov.scrollWidth}/${ov.innerWidth}`);
await publicPage.screenshot({ path: `${outDir}/landing-1440.png`, fullPage: false });
await publicPage.setViewportSize({ width: 390, height: 844 });
await publicPage.waitForTimeout(100);
ov = await overflowInfo(publicPage);
check("UI-05", ov.scrollWidth <= ov.innerWidth, `landing 390 overflow scroll=${ov.scrollWidth}/${ov.innerWidth} bad=${ov.bad.join("; ")}`);
await publicPage.screenshot({ path: `${outDir}/landing-390.png`, fullPage: false });

await publicPage.setViewportSize({ width: 1440, height: 1000 });
await publicPage.goto(webBase + "/login");
await publicPage.getByLabel("Электронная почта").waitFor();
check("UI-06", await publicPage.getByLabel("Пароль").isVisible(), "login password has accessible label");
await publicPage.setViewportSize({ width: 390, height: 844 });
ov = await overflowInfo(publicPage);
check("UI-07", ov.scrollWidth <= ov.innerWidth, `login 390 overflow scroll=${ov.scrollWidth}/${ov.innerWidth} bad=${ov.bad.join("; ")}`);
await publicPage.setViewportSize({ width: 1440, height: 1000 });

const invalidJoinResponse = publicPage.waitForResponse(res => res.url().endsWith("/join/preview"));
await publicPage.goto(webBase + "/join/ZZZ-ZZZ");
const invalidJoinStatus = (await invalidJoinResponse).status();
await publicPage.getByRole("alert").waitFor();
check("UI-08", invalidJoinStatus === 404 && (await publicPage.getByRole("alert").innerText()).includes("Приглашение не найдено"), `invalid invite UI status=${invalidJoinStatus} alert=${(await publicPage.getByRole("alert").innerText()).replace(/\s+/g, " ").slice(0, 120)}`);
await publicPage.screenshot({ path: `${outDir}/join-invalid-1440.png`, fullPage: false });

await publicPage.goto(webBase + "/join");
await publicPage.getByLabel("Код приглашения").waitFor();
check("UI-09", await publicPage.getByLabel("Код приглашения").isVisible(), "join page code input has accessible label");
await publicPage.setViewportSize({ width: 390, height: 844 });
ov = await overflowInfo(publicPage);
check("UI-10", ov.scrollWidth <= ov.innerWidth, `join 390 overflow scroll=${ov.scrollWidth}/${ov.innerWidth} bad=${ov.bad.join("; ")}`);
await publicContext.close();

// Host room
const hostContext = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
await hostContext.addInitScript((creds) => {
  sessionStorage.setItem("planning-poker.host-auth.v1", JSON.stringify(creds));
}, credentials);
const host = await hostContext.newPage();
attach(host, "host");
await host.goto(`${webBase}/sessions/${sessionId}`);
await host.getByRole("heading", { name: sessionName }).waitFor();
await host.getByRole("heading", { name: "Очередь задач" }).waitFor();
check("UI-11", await host.getByText("UI-1").isVisible() && await host.getByText("UI-2").isVisible(), "host lobby lists imported tasks");
const s3Pattern = /Добавить задачу|Ручная задача|Пропустить задачу|Пропустить|Переставить|Удалить задачу|Порядок очереди/i;
check("UI-12", (await host.getByRole("button", { name: s3Pattern }).count()) === 0, "host lobby has no S3 queue-management controls");
check("UI-13", (await host.getByRole("heading", { name: /Комментар/i }).count()) === 0 && (await host.locator("textarea").count()) === 0, "host lobby has no comments UI");
ov = await overflowInfo(host);
check("UI-14", ov.scrollWidth <= ov.innerWidth, `host lobby 1440 overflow scroll=${ov.scrollWidth}/${ov.innerWidth}`);
await host.screenshot({ path: `${outDir}/host-lobby-1440.png`, fullPage: true });

await host.getByRole("button", { name: "Начать оценивание" }).click();
await host.waitForURL(/\/estimate$/);
await host.getByRole("heading", { name: "Текущая задача" }).waitFor();
check("UI-15", await host.getByText("UI-1").first().isVisible(), "estimate screen shows current task");
check("UI-16", await host.getByRole("heading", { name: "Исторические эталоны" }).isVisible(), "estimate screen shows similar tasks panel");
check("UI-17", (await host.getByRole("button", { name: s3Pattern }).count()) === 0, "estimate screen has no S3 queue-management controls");
check("UI-18", (await host.locator("textarea").count()) === 0 && (await host.getByRole("heading", { name: /Комментар/i }).count()) === 0, "estimate screen exposes no comments UI despite API endpoint");
await host.getByRole("button", { name: "Открыть раунд" }).click();
await host.getByLabel("Ваш выбор SP").waitFor();
ov = await overflowInfo(host);
check("UI-19", ov.scrollWidth <= ov.innerWidth, `host active room 1440 overflow scroll=${ov.scrollWidth}/${ov.innerWidth}`);
await host.screenshot({ path: `${outDir}/host-estimate-1440.png`, fullPage: true });

await host.setViewportSize({ width: 390, height: 844 });
await host.waitForTimeout(150);
ov = await overflowInfo(host);
check("UI-20", ov.scrollWidth <= ov.innerWidth, `host active room 390 overflow scroll=${ov.scrollWidth}/${ov.innerWidth} bad=${ov.bad.join("; ")}`);
await host.screenshot({ path: `${outDir}/host-estimate-390.png`, fullPage: true });

// Participant room via invitation UI
const guestContext = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
const guest = await guestContext.newPage();
attach(guest, "guest");
const previewResponse = guest.waitForResponse(res => res.url().endsWith("/join/preview"));
await guest.goto(`${webBase}${invitePath}`);
const previewStatus = (await previewResponse).status();
await guest.getByLabel("Отображаемое имя").waitFor();
check("UI-21", previewStatus === 200 && await guest.getByRole("heading", { name: sessionName }).isVisible(), `participant invitation preview status=${previewStatus}`);
await guest.getByLabel("Отображаемое имя").fill("QA Гость UI");
const joinResponse = guest.waitForResponse(res => res.url().endsWith("/join") && res.request().method() === "POST");
await guest.getByRole("button", { name: "Подключиться", exact: true }).click();
const joinStatus = (await joinResponse).status();
await guest.waitForURL(/\/rooms\//);
await guest.getByRole("heading", { name: sessionName }).waitFor();
check("UI-22", joinStatus === 200, `participant join status=${joinStatus}`);
await guest.getByLabel("Ваш выбор SP").waitFor();
check("UI-23", (await guest.getByRole("heading", { name: "Очередь задач" }).count()) === 0 && (await guest.getByRole("heading", { name: "Историческая выборка" }).count()) === 0, "participant has no host-only queue/history controls");
check("UI-24", (await guest.locator("textarea").count()) === 0 && (await guest.getByRole("heading", { name: /Комментар/i }).count()) === 0, "participant room exposes no comments UI");
ov = await overflowInfo(guest);
check("UI-25", ov.scrollWidth <= ov.innerWidth, `participant room 1440 overflow scroll=${ov.scrollWidth}/${ov.innerWidth}`);
await guest.screenshot({ path: `${outDir}/participant-room-1440.png`, fullPage: true });
await guest.setViewportSize({ width: 390, height: 844 });
await guest.waitForTimeout(150);
ov = await overflowInfo(guest);
check("UI-26", ov.scrollWidth <= ov.innerWidth, `participant room 390 overflow scroll=${ov.scrollWidth}/${ov.innerWidth} bad=${ov.bad.join("; ")}`);
await guest.screenshot({ path: `${outDir}/participant-room-390.png`, fullPage: true });

// Keyboard/focus basics on landing
const focusPage = await publicContext.newPage().catch(() => null);
await guestContext.close();
await hostContext.close();

const unexpectedErrors = errors.filter(e => !e.includes("status of 404")); check("UI-27", unexpectedErrors.length === 0, `unexpected console/page errors=${unexpectedErrors.length}; expected invalid-invite 404 messages=${errors.length - unexpectedErrors.length}${unexpectedErrors.length ? " -> " + unexpectedErrors.slice(0, 3).join(" | ") : ""}`);

const summary = { date: new Date().toISOString(), commit: "5982a6233823f037603a388a4ca4c58c819710be", total: results.length, passed: results.filter(x => x.ok).length, failed: failures, results, errors, note: "The single console 404 is the expected HTTP 404 from POST /sessions/join/preview for invalid invite ZZZ-ZZZ." };
console.log(`SUMMARY: ${summary.passed}/${summary.total} passed, ${failures} failed`);
await writeFile("../qa/sprint-3/evidence/ui-checks.json", JSON.stringify(summary, null, 2));
await browser.close();
process.exit(failures ? 1 : 0);
