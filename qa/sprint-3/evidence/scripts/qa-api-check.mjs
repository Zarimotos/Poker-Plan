const base = "http://localhost:5268/api/v1";
const stamp = Date.now();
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
  const res = await fetch(base + path, { method, headers: h, body: payload });
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch {}
  return { status: res.status, json, text, headers: res.headers };
}
function multipart(text, filename = "file.csv") {
  const f = new FormData();
  f.append("file", new Blob([text], { type: "text/csv" }), filename);
  return f;
}
function csv(rows) { return rows.join("\r\n"); }

const email = `qa-mvp-${stamp}@example.test`;
const email2 = `qa-other-${stamp}@example.test`;
const password = "QaTestPassword-12345";

let r = await req("GET", "/../health").catch(() => null);
r = await fetch("http://localhost:5268/health");
check("ENV-01", r.status === 200, `health=${r.status}`);
r = await fetch("http://localhost:5268/health/db");
check("ENV-02", r.status === 200, `health/db=${r.status}`);

r = await req("GET", "/sessions");
check("AUTH-01", r.status === 401, `unauthorized sessions status=${r.status}`);

r = await req("POST", "/auth/register", { body: { displayName: "QA Ведущий", email, password } });
check("AUTH-02", r.status === 200 || r.status === 201 || r.status === 204, `register status=${r.status}`);
r = await req("POST", "/auth/register", { body: { displayName: "QA Ведущий 2", email: email.toUpperCase(), password } });
check("AUTH-03", r.status === 409, `duplicate email status=${r.status} code=${r.json?.code}`);
r = await req("POST", "/auth/register", { body: { displayName: " ", email: `blank-${stamp}@example.test`, password } });
check("AUTH-04", r.status === 400, `blank register status=${r.status} code=${r.json?.code}`);
r = await req("POST", "/auth/login", { body: { email, password: "wrong-password" } });
check("AUTH-05", r.status === 401, `wrong password status=${r.status}`);
r = await req("POST", "/auth/login", { body: { email, password } });
check("AUTH-06", r.status === 200 && !!r.json?.accessToken && !!r.json?.refreshToken, `login status=${r.status}`);
const hostToken = r.json.accessToken;
const refreshToken = r.json.refreshToken;
r = await req("GET", "/auth/me", { token: hostToken });
check("AUTH-07", r.status === 200 && r.json?.email === email, `me status=${r.status} emailMatches=${r.json?.email === email}`);
r = await req("POST", "/auth/refresh", { body: { refreshToken } });
check("AUTH-08", r.status === 200 && r.json?.refreshToken !== refreshToken, `refresh status=${r.status}`);
const hostToken2 = r.json.accessToken;
const newRefresh = r.json.refreshToken;
r = await req("POST", "/auth/refresh", { body: { refreshToken } });
check("AUTH-09", r.status === 401, `reused refresh status=${r.status}`);
r = await req("GET", "/sessions", { token: "tampered.token" });
check("AUTH-10", r.status === 401, `tampered token status=${r.status}`);

r = await req("POST", "/auth/register", { body: { displayName: "QA Другой", email: email2, password } });
check("AUTH-11", r.status === 200 || r.status === 201 || r.status === 204, `register outsider status=${r.status}`);
r = await req("POST", "/auth/login", { body: { email: email2, password } });
const otherToken = r.json?.accessToken;
check("AUTH-12", !!otherToken, `login outsider status=${r.status}`);

const idemA = `qa-${stamp}-a`;
r = await req("POST", "/sessions", { token: hostToken2, body: { name: "QA MVP сессия" }, headers: { "Idempotency-Key": idemA } });
check("SES-01", r.status === 201 && !!r.json?.id, `create status=${r.status}`);
const mainId = r.json.id;
r = await req("POST", "/sessions", { token: hostToken2, body: { name: "QA MVP сессия" }, headers: { "Idempotency-Key": idemA } });
check("SES-02", r.status === 201 && r.json?.id === mainId, `idempotent create same=${r.json?.id === mainId}`);
r = await req("POST", "/sessions", { token: hostToken2, body: { name: "Другое имя" }, headers: { "Idempotency-Key": idemA } });
check("SES-03", r.status === 409 && r.json?.code === "IDEMPOTENCY_KEY_REUSED", `key reuse status=${r.status} code=${r.json?.code}`);
r = await req("POST", "/sessions", { token: hostToken2, body: { name: "  " } });
check("SES-04", r.status === 400 && r.json?.code === "INVALID_SESSION_NAME", `blank name status=${r.status} code=${r.json?.code}`);
r = await req("POST", "/sessions", { token: hostToken2, body: { name: "QA Вторая сессия" } });
const secondId = r.json.id;
r = await req("GET", `/sessions/${mainId}`, { token: hostToken2 });
check("SES-05", r.status === 200 && r.json?.name === "QA MVP сессия" && r.json?.status === "CREATED", `get session status=${r.status} state=${r.json?.status}`);
r = await req("GET", `/sessions/${mainId}`, { token: otherToken });
check("SES-06", r.status === 403 && r.json?.code === "OWNER_REQUIRED", `foreign session status=${r.status} code=${r.json?.code}`);
r = await req("GET", "/sessions/not-a-guid", { token: hostToken2 });
check("SES-07", r.status === 400 && r.json?.code === "INVALID_SESSION_ID", `invalid id status=${r.status} code=${r.json?.code}`);
r = await req("GET", "/sessions?status=all&limit=1", { token: hostToken2 });
const page1 = r.json;
check("SES-08", r.status === 200 && page1?.items?.length === 1 && !!page1?.nextCursor, `list page1 count=${page1?.items?.length} hasCursor=${!!page1?.nextCursor}`);
r = await req("GET", `/sessions?status=all&limit=1&cursor=${encodeURIComponent(page1.nextCursor)}`, { token: hostToken2 });
check("SES-09", r.status === 200 && r.json?.items?.length === 1 && r.json?.items?.[0]?.id !== page1?.items?.[0]?.id, `list page2 count=${r.json?.items?.length}`);
r = await req("GET", "/sessions?status=active&limit=101", { token: hostToken2 });
check("SES-10", r.status === 400 && r.json?.code === "INVALID_SESSION_FILTER", `invalid filter status=${r.status} code=${r.json?.code}`);
r = await req("GET", "/sessions?status=all", { token: otherToken });
check("SES-11", r.status === 200 && r.json?.items?.length === 0, `other owner isolated count=${r.json?.items?.length}`);

// CSV import boundary checks on main session
r = await req("POST", `/sessions/${mainId}/csv/preview`, { token: hostToken2, form: multipart("a,b\n1,2", "tasks.txt") });
check("CSV-01", r.status === 415 && r.json?.code === "FILE_INVALID_FORMAT", `txt extension status=${r.status} code=${r.json?.code}`);
r = await req("POST", `/sessions/${mainId}/csv/preview`, { token: hostToken2, form: multipart("", "empty.csv") });
check("CSV-02", r.status === 400 && r.json?.code === "FILE_EMPTY", `empty status=${r.status} code=${r.json?.code}`);
r = await req("POST", `/sessions/${mainId}/csv/preview`, { token: hostToken2, form: multipart("id,title\n1,\"bad", "bad.csv") });
check("CSV-03", r.status === 400 && r.json?.code === "FILE_INVALID_FORMAT", `malformed status=${r.status} code=${r.json?.code}`);
r = await req("POST", `/sessions/${mainId}/csv/preview`, { token: hostToken2, form: multipart("id,title,sp\n", "headers.csv") });
check("CSV-04", r.status === 400 && r.json?.code === "FILE_EMPTY", `headers only status=${r.status} code=${r.json?.code}`);
r = await req("POST", `/sessions/${mainId}/csv/preview`, { token: otherToken, form: multipart("id,title,sp\n1,a,", "q.csv") });
check("CSV-05", r.status === 403 && r.json?.code === "OWNER_REQUIRED", `foreign upload status=${r.status} code=${r.json?.code}`);

const queueCsv = "\uFEFF" + csv([
  "Ключ,Название,Описание,Старый SP,Ссылка,Теги,Контекст",
  'T-1,"Экспорт, CSV","Первая строка\nвторая строка",13,https://example.test/T-1,"csv;экспорт",Длинное значение',
  "T-2,,Нет заголовка,5,,,",
  "T-1,Дубль ID,Дубликат,3,,,",
  'T-3,"Вторая задача","Описание 2",99,https://example.test/T-3,"тег",Ещё',
]);
r = await req("POST", `/sessions/${mainId}/csv/preview`, { token: hostToken2, form: multipart(queueCsv, "queue-qa.csv") });
check("CSV-06", r.status === 200 && r.json?.totalRows === 4 && r.json?.columns?.length === 7, `upload rows=${r.json?.totalRows} cols=${r.json?.columns?.length}`);
const previewId1 = r.json.previewId;
check("CSV-07", r.json?.columns?.[0]?.name === "Ключ", `BOM stripped header=${r.json?.columns?.[0]?.name}`);
r = await req("GET", `/sessions/${mainId}/csv/preview`, { token: hostToken2 });
check("CSV-08", r.status === 200 && r.json?.previewId === previewId1 && r.json?.mapping === null && r.json?.preview === null, `read unmapped draft status=${r.status} mapping=${r.json?.mapping}`);
r = await req("PUT", `/sessions/${mainId}/csv/preview`, { token: hostToken2, body: { previewId: previewId1, mapping: [ { role: "TASK_ID", columnIndex: 0 }, { role: "TITLE", columnIndex: 1 } ] } });
check("CSV-09", r.status === 400 && r.json?.code === "MISSING_REQUIRED_COLUMN", `missing SP mapping status=${r.status} code=${r.json?.code}`);
const mapping = [
  { role: "TASK_ID", columnIndex: 0 },
  { role: "TITLE", columnIndex: 1 },
  { role: "DESCRIPTION", columnIndex: 2 },
  { role: "FINAL_SP_TARGET", columnIndex: 3 },
  { role: "YOUTRACK_URL", columnIndex: 4 },
  { role: "TAGS", columnIndex: 5 },
  { role: "ATTRIBUTE", columnIndex: 6, attributeName: "Контекст" },
];
r = await req("PUT", `/sessions/${mainId}/csv/preview`, { token: hostToken2, body: { previewId: previewId1, mapping } });
check("CSV-10", r.status === 200 && r.json?.validTasks === 2 && r.json?.invalidRows === 2 && r.json?.previewId !== previewId1, `mapped valid=${r.json?.validTasks} invalid=${r.json?.invalidRows}`);
const previewId2 = r.json.previewId;
const invalidTasks = r.json?.tasks?.filter(t => t.errors?.length > 0) ?? []; check("CSV-11", invalidTasks.length === 2 && invalidTasks.some(t => t.errors.some(e => e.field === "title")) && invalidTasks.some(t => t.errors.some(e => e.field === "externalId")), `row errors=${JSON.stringify(invalidTasks.map(t => ({ row: t.rowNumber, fields: t.errors.map(e => e.field) })))}`);
r = await req("PUT", `/sessions/${mainId}/csv/preview`, { token: hostToken2, body: { previewId: previewId2, mapping: [ ...mapping, { role: "TITLE", columnIndex: 6 } ] } });
check("CSV-12", r.status === 400 && r.json?.code === "INVALID_MAPPING", `duplicate role status=${r.status} code=${r.json?.code}`);
r = await req("GET", `/sessions/${mainId}/csv/preview`, { token: hostToken2 });
check("CSV-13", r.status === 200 && r.json?.previewId === previewId2 && r.json?.preview?.validTasks === 2, `restore mapped draft previewIdSame=${r.json?.previewId === previewId2}`);
r = await req("POST", `/sessions/${mainId}/csv/import`, { token: hostToken2, body: { previewId: previewId1 } });
check("CSV-14", r.status === 409 && r.json?.code === "STALE_PREVIEW", `stale confirm status=${r.status} code=${r.json?.code}`);
r = await req("POST", `/sessions/${mainId}/csv/import`, { token: hostToken2, body: { previewId: previewId2 } });
check("CSV-15", r.status === 201 && r.json?.importedCount === 2, `confirm status=${r.status} count=${r.json?.importedCount}`);
r = await req("POST", `/sessions/${mainId}/csv/import`, { token: hostToken2, body: { previewId: previewId2 } });
check("CSV-16", r.status === 200 && r.json?.alreadyImported === true, `idempotent confirm status=${r.status} already=${r.json?.alreadyImported}`);
r = await req("POST", `/sessions/${mainId}/csv/preview`, { token: hostToken2, form: multipart("id,title,sp\nX,Y,", "second.csv") });
check("CSV-17", r.status === 409 && r.json?.code === "ALREADY_IMPORTED", `second upload status=${r.status} code=${r.json?.code}`);
r = await req("GET", `/sessions/${mainId}/tasks`, { token: hostToken2 });
check("CSV-18", r.status === 200 && r.json?.totalTasks === 2 && r.json?.tasks?.[0]?.externalId === "T-1" && r.json?.tasks?.[1]?.externalId === "T-3", `queue order=${r.json?.tasks?.map(t => t.externalId).join(",")}`);

// Draft cancellation on second session
r = await req("POST", `/sessions/${secondId}/csv/preview`, { token: hostToken2, form: multipart("id,title,sp\nX,Y,", "cancel.csv") });
const cancelPreview = r.json.previewId;
r = await req("DELETE", `/sessions/${secondId}/csv/preview/${cancelPreview}`, { token: hostToken2 });
check("CSV-19", r.status === 204, `cancel draft status=${r.status}`);
r = await req("GET", `/sessions/${secondId}/csv/preview`, { token: hostToken2 });
check("CSV-20", r.status === 404 && r.json?.code === "CSV_DRAFT_NOT_FOUND", `draft after cancel status=${r.status} code=${r.json?.code}`);
r = await req("POST", `/sessions/${secondId}/start`, { token: hostToken2 });
check("EST-01", r.status === 409 && r.json?.code === "INVALID_SESSION_STATE", `start without import status=${r.status} code=${r.json?.code}`);

// History validation/replace on main before start
const historyA = csv([
  "id,title,storyPoints,description,url,tags",
  'H-1,"Экспорт CSV","3","Первая строка CSV","https://example.test/H-1","csv;экспорт"',
  'H-2,"Другая задача","0","Описание","","тег"',
  "H-3,Экспорт отчёта,0.5,,,",
  "H-4,Плохая,unknown,,,",
]);
r = await req("PUT", `/sessions/${mainId}/history`, { token: hostToken2, form: multipart("id,title\nH-1,X", "bad-header.csv") });
check("HIS-01", r.status === 400 && r.json?.code === "HISTORY_REQUIRED_COLUMNS", `history missing columns status=${r.status} code=${r.json?.code}`);
r = await req("PUT", `/sessions/${mainId}/history`, { token: hostToken2, form: multipart("id,title,storyPoints\nX,,bad", "no-valid.csv") });
check("HIS-02", r.status === 422 && r.json?.code === "HISTORY_NO_VALID_ROWS", `history no valid status=${r.status} code=${r.json?.code}`);
r = await req("GET", `/sessions/${mainId}/history`, { token: hostToken2 });
check("HIS-03", r.status === 404 && r.json?.code === "HISTORY_NOT_FOUND", `history absent status=${r.status} code=${r.json?.code}`);
r = await req("PUT", `/sessions/${mainId}/history`, { token: hostToken2, form: multipart(historyA, "history-a.csv") });
check("HIS-04", r.status === 200 && r.json?.acceptedRows === 3 && r.json?.rejectedRows === 1 && r.json?.totalRows === 4, `history A accepted=${r.json?.acceptedRows} rejected=${r.json?.rejectedRows}`);
r = await req("PUT", `/sessions/${mainId}/history`, { token: hostToken2, form: multipart("id,title,storyPoints\nX,No valid,bad", "history-invalid.csv") });
check("HIS-05", r.status === 422 && r.json?.code === "HISTORY_NO_VALID_ROWS", `invalid replacement status=${r.status}`);
r = await req("GET", `/sessions/${mainId}/history`, { token: hostToken2 });
check("HIS-06", r.status === 200 && r.json?.acceptedRows === 3 && r.json?.fileName === "history-a.csv", `previous history kept accepted=${r.json?.acceptedRows} file=${r.json?.fileName}`);
r = await req("GET", `/sessions/${mainId}/history`, { token: otherToken });
check("HIS-07", r.status === 403, `foreign history read status=${r.status}`);

// Invitation and participants
r = await req("POST", `/sessions/${mainId}/invitations`, { token: hostToken2 });
check("COL-01", r.status === 200 && /^[A-Z]{6}$/.test(r.json?.inviteCode ?? "") && /^\/join\/[a-f0-9]{32}$/i.test(r.json?.invitePath ?? ""), `invitation codeFormat=${/^[A-Z]{6}$/.test(r.json?.inviteCode ?? "")} pathFormat=${/^\/join\/[a-f0-9]{32}$/i.test(r.json?.invitePath ?? "")}`);
const inviteCode = r.json.inviteCode;
const inviteToken = r.json.invitePath.split("/").pop();
r = await req("POST", "/sessions/join/preview", { body: { inviteCode: "ZZZZZZ" } });
check("COL-02", r.status === 404 && r.json?.code === "INVITE_INVALID", `invalid code preview status=${r.status} code=${r.json?.code}`);
r = await req("POST", "/sessions/join", { body: { inviteCode: "ZZZZZZ", displayName: "Гость" } });
check("COL-03", r.status === 404 && r.json?.code === "INVITE_INVALID", `invalid code join status=${r.status} code=${r.json?.code}`);
r = await req("POST", "/sessions/join/preview", { body: { inviteCode: inviteCode.toLowerCase() } });
check("COL-04", r.status === 200 && r.json?.sessionName === "QA MVP сессия" && r.json?.inviteToken === inviteToken, `preview case-insensitive status=${r.status}`);
r = await req("POST", "/sessions/join", { body: { inviteCode, displayName: "  ", joinAttemptId: crypto.randomUUID() } });
check("COL-05", r.status === 400 && r.json?.code === "INVALID_DISPLAY_NAME", `blank guest name status=${r.status} code=${r.json?.code}`);
const joinAttempt1 = crypto.randomUUID();
r = await req("POST", "/sessions/join", { body: { inviteCode, displayName: "Гость 1", joinAttemptId: joinAttempt1 } });
check("COL-06", r.status === 200 && !!r.json?.participantToken, `join guest1 status=${r.status}`);
const guest1Token = r.json.participantToken;
const guest1Id = r.json.participantId;
r = await req("POST", "/sessions/join", { body: { inviteToken, displayName: "Гость 1", joinAttemptId: joinAttempt1 } });
check("COL-07", r.status === 200 && r.json?.participantId === guest1Id, `join retry same participant=${r.json?.participantId === guest1Id}`);
r = await req("POST", "/sessions/join", { body: { inviteCode, displayName: "Другое имя", joinAttemptId: joinAttempt1 } });
check("COL-08", r.status === 409 && r.json?.code === "JOIN_ATTEMPT_REUSED", `retry changed name status=${r.status} code=${r.json?.code}`);
r = await req("POST", "/sessions/join", { body: { inviteCode, displayName: "Гость 2", joinAttemptId: crypto.randomUUID() } });
const guest2Token = r.json.participantToken;
check("COL-09", r.status === 200 && !!guest2Token, `join guest2 status=${r.status}`);

// Roles and history lock
r = await req("GET", `/sessions/${mainId}/state`, { token: hostToken2 });
check("COL-10", r.status === 200 && r.json?.role === "HOST" && r.json?.participants?.length === 3 && r.json?.canOpenRound === false, `host lobby state role=${r.json?.role} participants=${r.json?.participants?.length}`);
r = await req("GET", `/sessions/${mainId}/state`, { token: guest1Token });
check("COL-11", r.status === 200 && r.json?.role === "PARTICIPANT" && r.json?.participants?.length === 3, `guest state role=${r.json?.role}`);
r = await req("GET", `/sessions/${mainId}/state`, { token: otherToken });
check("COL-12", r.status === 403 && r.json?.code === "MEMBERSHIP_REQUIRED", `foreign state status=${r.status} code=${r.json?.code}`);
r = await req("PUT", `/sessions/${mainId}/history`, { token: guest1Token, form: multipart(historyA, "g.csv") });
check("COL-13", r.status === 403, `guest upload history status=${r.status} code=${r.json?.code}`);
r = await req("POST", `/sessions/${mainId}/invitations`, { token: guest1Token });
check("COL-14", r.status === 403 && r.json?.code === "OWNER_REQUIRED", `guest invite status=${r.status} code=${r.json?.code}`);
r = await req("POST", `/sessions/${mainId}/start`, { token: guest1Token });
check("COL-15", r.status === 403, `guest start status=${r.status} code=${r.json?.code}`);

// Start and similar/history lock
r = await req("POST", `/sessions/${mainId}/start`, { token: hostToken2 });
check("EST-02", r.status === 200 && r.json?.status === "IN_PROGRESS", `start status=${r.status} state=${r.json?.status}`);
r = await req("POST", `/sessions/${mainId}/start`, { token: hostToken2 });
check("EST-03", r.status === 200 && r.json?.status === "IN_PROGRESS", `start idempotent status=${r.status}`);
r = await req("GET", `/sessions/${mainId}/tasks/current`, { token: hostToken2 });
const task1 = r.json.task.id;
check("EST-04", r.status === 200 && r.json?.task?.externalId === "T-1" && r.json?.progress?.total === 2, `current task=${r.json?.task?.externalId} total=${r.json?.progress?.total}`);
r = await req("GET", `/sessions/${mainId}/tasks`, { token: hostToken2 });
const taskIds = r.json.tasks.map(t => t.id);
const task2 = taskIds[1];
r = await req("PUT", `/sessions/${mainId}/history`, { token: hostToken2, form: multipart(historyA, "locked.csv") });
check("HIS-08", r.status === 409 && r.json?.code === "HISTORY_LOCKED", `history replace after start status=${r.status} code=${r.json?.code}`);
r = await req("DELETE", `/sessions/${mainId}/history`, { token: hostToken2 });
check("HIS-09", r.status === 409 && r.json?.code === "HISTORY_LOCKED", `history delete after start status=${r.status} code=${r.json?.code}`);
r = await req("GET", `/sessions/${mainId}/tasks/${task1}/similar?limit=5`, { token: hostToken2 });
check("SIM-01", r.status === 200 && r.json?.status === "ready" && r.json?.items?.length >= 1 && r.json?.items?.[0]?.id === "H-1", `similar current host status=${r.status} items=${r.json?.items?.map(i => i.id).join(",")}`);
r = await req("GET", `/sessions/${mainId}/tasks/${task1}/similar`, { token: guest1Token });
check("SIM-02", r.status === 200 && r.json?.status === "ready", `similar current guest status=${r.status}`);
r = await req("GET", `/sessions/${mainId}/tasks/${task2}/similar`, { token: guest1Token });
check("SIM-03", r.status === 409 && r.json?.code === "TASK_NOT_CURRENT", `similar non-current status=${r.status} code=${r.json?.code}`);
r = await req("GET", `/sessions/${mainId}/tasks/${task1}/similar?limit=6`, { token: hostToken2 });
check("SIM-04", r.status === 400 && r.json?.code === "INVALID_LIMIT", `similar limit 6 status=${r.status} code=${r.json?.code}`);
r = await req("GET", `/sessions/${mainId}/tasks/${task1}/similar`, { token: otherToken });
check("SIM-05", r.status === 403 && r.json?.code === "MEMBERSHIP_REQUIRED", `similar foreign status=${r.status} code=${r.json?.code}`);

// Round and votes
r = await req("POST", `/sessions/${mainId}/rounds`, { token: guest1Token, body: { taskId: task1 } });
check("RND-01", r.status === 403 && r.json?.code === "OWNER_REQUIRED", `guest open round status=${r.status} code=${r.json?.code}`);
r = await req("POST", `/sessions/${mainId}/rounds`, { token: hostToken2, body: { taskId: task2 } });
check("RND-02", r.status === 409 && r.json?.code === "TASK_NOT_CURRENT", `open non-current round status=${r.status} code=${r.json?.code}`);
r = await req("POST", `/sessions/${mainId}/rounds`, { token: hostToken2, body: { taskId: task1 } });
check("RND-03", r.status === 200 && !!r.json?.roundId, `open round status=${r.status}`);
const round1 = r.json.roundId;
r = await req("POST", `/sessions/${mainId}/rounds`, { token: hostToken2, body: { taskId: task1 } });
check("RND-04", r.status === 200 && r.json?.roundId === round1, `reopen same round id status=${r.status}`);
r = await req("POST", `/sessions/${mainId}/rounds/${round1}/reveal`, { token: hostToken2 });
check("RND-05", r.status === 409 && r.json?.code === "NO_VOTES", `reveal no votes status=${r.status} code=${r.json?.code}`);
r = await req("POST", `/sessions/${mainId}/rounds/${round1}/finalize`, { token: hostToken2, body: { storyPoints: 5 } });
check("RND-06", r.status === 409 && r.json?.code === "ROUND_CLOSED", `finalize before reveal status=${r.status} code=${r.json?.code}`);
r = await req("PUT", `/sessions/${mainId}/rounds/${round1}/vote`, { token: guest1Token, body: { storyPoints: 0 } });
check("RND-07", r.status === 200 && r.json?.ownVote === 0, `zero vote status=${r.status} ownVote=${r.json?.ownVote}`);
r = await req("PUT", `/sessions/${mainId}/rounds/${round1}/vote`, { token: guest1Token, body: { storyPoints: 0 } });
check("RND-08", r.status === 200 && r.json?.ownVote === 0, `repeat zero vote status=${r.status}`);
r = await req("PUT", `/sessions/${mainId}/rounds/${round1}/vote`, { token: guest1Token, body: { storyPoints: 1 } });
check("RND-09", r.status === 409 && r.json?.code === "VOTE_ALREADY_CAST", `change vote status=${r.status} code=${r.json?.code}`);
r = await req("PUT", `/sessions/${mainId}/rounds/${round1}/vote`, { token: guest2Token, body: { storyPoints: 99 } });
check("RND-10", r.status === 400 && r.json?.code === "INVALID_STORY_POINTS", `invalid vote status=${r.status} code=${r.json?.code}`);
r = await req("PUT", `/sessions/${mainId}/rounds/${round1}/vote`, { token: hostToken2, body: { storyPoints: 2 } });
check("RND-11", r.status === 200 && r.json?.ownVote === 2, `host vote status=${r.status}`);
r = await req("PUT", `/sessions/${mainId}/rounds/${round1}/vote`, { token: guest2Token, body: { storyPoints: 3 } });
check("RND-12", r.status === 200 && r.json?.ownVote === 3, `guest2 vote status=${r.status}`);
r = await req("GET", `/sessions/${mainId}/state`, { token: guest2Token });
const preReveal = r.json;
check("RND-13", preReveal.round?.votes === null && preReveal.round?.statistics === null && preReveal.round?.ownVote === 3 && preReveal.participants.filter(p => p.hasVoted).length === 3, `votes hidden before reveal votes=${JSON.stringify(preReveal.round?.votes)} own=${preReveal.round?.ownVote}`);
r = await req("POST", `/sessions/${mainId}/rounds/${round1}/reveal`, { token: guest1Token });
check("RND-14", r.status === 403 && r.json?.code === "OWNER_REQUIRED", `guest reveal status=${r.status} code=${r.json?.code}`);
r = await req("POST", `/sessions/${mainId}/rounds/${round1}/reveal`, { token: hostToken2 });
check("RND-15", r.status === 200 && r.json?.phase === "REVEALED", `reveal status=${r.status} phase=${r.json?.phase}`);
r = await req("GET", `/sessions/${mainId}/state`, { token: guest1Token });
const revealed = r.json;
check("RND-16", revealed.round?.votes?.length === 3 && revealed.round?.statistics?.voteCount === 3 && revealed.round?.statistics?.min === 0 && revealed.round?.statistics?.max === 3, `votes visible count=${revealed.round?.votes?.length} stats=${JSON.stringify(revealed.round?.statistics)}`);
r = await req("POST", `/sessions/${mainId}/rounds/${round1}/finalize`, { token: guest1Token, body: { storyPoints: 8 } });
check("RND-17", r.status === 403 && r.json?.code === "OWNER_REQUIRED", `guest finalize status=${r.status} code=${r.json?.code}`);
r = await req("POST", `/sessions/${mainId}/rounds/${round1}/finalize`, { token: hostToken2, body: { storyPoints: 8 } });
check("RND-18", r.status === 200 && r.json?.phase === "FINALIZED" && r.json?.finalStoryPoints === 8, `finalize 8 status=${r.status}`);
r = await req("POST", `/sessions/${mainId}/rounds/${round1}/finalize`, { token: hostToken2, body: { storyPoints: 8 } });
check("RND-19", r.status === 200 && r.json?.finalStoryPoints === 8, `idempotent finalize status=${r.status}`);
r = await req("POST", `/sessions/${mainId}/rounds/${round1}/finalize`, { token: hostToken2, body: { storyPoints: 5 } });
check("RND-20", r.status === 409, `different finalize status=${r.status} code=${r.json?.code}`);
r = await req("GET", `/sessions/${mainId}/state`, { token: guest2Token });
check("RND-21", r.json?.currentTask?.externalId === "T-3" && r.json?.lastCompletedRound?.finalStoryPoints === 8 && r.json?.progress?.estimatedTasks === 1, `next task=${r.json?.currentTask?.externalId} last=${r.json?.lastCompletedRound?.finalStoryPoints}`);
const nextTaskId = r.json.currentTask.id;

// Comments API (backend only; checked separately in UI)
r = await req("POST", `/sessions/${mainId}/tasks/${nextTaskId}/comments`, { token: guest1Token, body: { text: "Комментарий гостя" } });
check("COM-01", r.status === 200 && r.json?.text === "Комментарий гостя", `guest comment status=${r.status}`);
r = await req("POST", `/sessions/${mainId}/tasks/${nextTaskId}/comments`, { token: guest1Token, body: { text: " " } });
check("COM-02", r.status === 400 && r.json?.code === "INVALID_COMMENT", `blank comment status=${r.status} code=${r.json?.code}`);
r = await req("GET", `/sessions/${mainId}/tasks/${nextTaskId}/comments`, { token: hostToken2 });
check("COM-03", r.status === 200 && r.json?.items?.length === 1 && r.json?.items?.[0]?.text === "Комментарий гостя", `read comment count=${r.json?.items?.length}`);

// Single-host estimate for second task
r = await req("POST", `/sessions/${mainId}/tasks/${nextTaskId}/estimate`, { token: guest1Token, body: { storyPoints: 0.5 } });
check("EST-05", r.status === 403, `guest manual estimate status=${r.status} code=${r.json?.code}`);
r = await req("POST", `/sessions/${mainId}/tasks/${nextTaskId}/estimate`, { token: hostToken2, body: { storyPoints: 4 } });
check("EST-06", r.status === 400 && r.json?.code === "INVALID_STORY_POINTS", `invalid manual estimate status=${r.status} code=${r.json?.code}`);
r = await req("POST", `/sessions/${mainId}/tasks/${nextTaskId}/estimate`, { token: hostToken2, body: { storyPoints: 0.5 } });
check("EST-07", r.status === 200 && !r.json?.hasNextTask, `manual estimate 0.5 status=${r.status} hasNext=${r.json?.hasNextTask}`);

// Partial summary/export, guests, complete
r = await req("GET", `/sessions/${mainId}/summary`, { token: hostToken2 });
check("SUM-01", r.status === 200 && r.json?.estimatedTasks === 2 && r.json?.totalTasks === 2 && r.json?.totalStoryPoints === 8.5, `partial summary host est=${r.json?.estimatedTasks} sum=${r.json?.totalStoryPoints}`);
r = await req("GET", `/sessions/${mainId}/summary`, { token: guest1Token });
check("SUM-02", r.status === 409 && r.json?.code === "SESSION_NOT_COMPLETED", `guest summary before complete status=${r.status} code=${r.json?.code}`);
r = await req("GET", `/sessions/${mainId}/csv/export`, { token: hostToken2 });
check("EXP-01", r.status === 409 && r.json?.code === "SESSION_NOT_COMPLETED", `export before complete status=${r.status} code=${r.json?.code}`);
r = await req("POST", `/sessions/${mainId}/complete`, { token: guest1Token });
check("SUM-03", r.status === 403, `guest complete status=${r.status} code=${r.json?.code}`);
r = await req("POST", `/sessions/${mainId}/complete`, { token: hostToken2 });
check("SUM-04", r.status === 200 && r.json?.status === "COMPLETED", `complete status=${r.status} state=${r.json?.status}`);
r = await req("POST", `/sessions/${mainId}/complete`, { token: hostToken2 });
check("SUM-05", r.status === 200 && r.json?.status === "COMPLETED", `complete idempotent status=${r.status}`);
r = await req("GET", `/sessions/${mainId}/summary`, { token: guest1Token });
check("SUM-06", r.status === 200 && r.json?.totalStoryPoints === 8.5, `guest summary after complete status=${r.status} sum=${r.json?.totalStoryPoints}`);
r = await req("GET", `/sessions/${mainId}/csv/export`, { token: guest1Token });
check("EXP-02", r.status === 403, `guest export status=${r.status}`);
r = await req("GET", `/sessions/${mainId}/csv/export`, { token: hostToken2 });
const csvText = r.text;
check("EXP-03", r.status === 200 && (r.headers.get("content-type") ?? "").includes("text/csv") && (r.headers.get("content-disposition") ?? "").includes(".csv"), `export status=${r.status} type=${r.headers.get("content-type")}`);
const crlfRows = csvText.split("\r\n").filter(Boolean);
check("EXP-04", crlfRows.length === 5 && crlfRows[0].replaceAll('"', "") === "Ключ,Название,Описание,Старый SP,Ссылка,Теги,Контекст", `export lines=${crlfRows.length} header=${crlfRows[0]}`);
check("EXP-05", crlfRows[1].startsWith('"T-1","Экспорт, CSV","Первая строка\nвторая строка","8"'), `export row1=${crlfRows[1]}`);
check("EXP-06", crlfRows[2].startsWith('"T-2","","Нет заголовка","5"'), `invalid row preserved old SP row2=${crlfRows[2]}`);
check("EXP-07", crlfRows[3].startsWith('"T-1","Дубль ID","Дубликат","3"'), `duplicate invalid row preserved old SP row3=${crlfRows[3]}`);
check("EXP-08", crlfRows[4].startsWith('"T-3","Вторая задача","Описание 2","0.5"'), `export row4=${crlfRows[4]}`);
r = await req("GET", `/sessions/${mainId}/csv/export`, { token: hostToken2 });
check("EXP-09", r.status === 200 && r.text === csvText, `repeat export identical=${r.text === csvText}`);
r = await req("POST", "/sessions/join/preview", { body: { inviteCode } });
check("COL-16", r.status === 404, `completed invite preview status=${r.status}`);
r = await req("POST", "/sessions/join", { body: { inviteCode, displayName: "Поздний" } });
check("COL-17", r.status === 404 || r.status === 409, `completed join status=${r.status} code=${r.json?.code}`);
r = await req("POST", `/sessions/${mainId}/tasks/${nextTaskId}/comments`, { token: guest1Token, body: { text: "После завершения" } });
check("COM-04", r.status === 409 && r.json?.code === "SESSION_COMPLETED", `comment after complete status=${r.status} code=${r.json?.code}`);

// Completed session without import
r = await req("POST", `/sessions/${secondId}/invitations`, { token: hostToken2 });
r = await req("POST", `/sessions/${secondId}/csv/preview`, { token: hostToken2, form: multipart("id,title,sp\nX,Y,", "one.csv") });
const p1 = r.json.previewId;
r = await req("PUT", `/sessions/${secondId}/csv/preview`, { token: hostToken2, body: { previewId: p1, mapping: [ { role: "TASK_ID", columnIndex: 0 }, { role: "TITLE", columnIndex: 1 }, { role: "FINAL_SP_TARGET", columnIndex: 2 } ] } });
const p2 = r.json.previewId;
r = await req("POST", `/sessions/${secondId}/csv/import`, { token: hostToken2, body: { previewId: p2 } });
r = await req("POST", `/sessions/${secondId}/start`, { token: hostToken2 });
r = await req("GET", `/sessions/${secondId}/tasks/current`, { token: hostToken2 });
const oneTask = r.json.task.id;
r = await req("POST", `/sessions/${secondId}/tasks/${oneTask}/estimate`, { token: hostToken2, body: { storyPoints: 1 } });
r = await req("POST", `/sessions/${secondId}/complete`, { token: hostToken2 });
check("SUM-07", r.status === 200, `complete second session status=${r.status}`);
r = await req("GET", `/sessions/${secondId}/csv/export`, { token: hostToken2 });
check("EXP-10", r.status === 200, `export second session status=${r.status}`);

// Unimported session completed is impossible via API, so check API contract not reachable;
// S3 absence probes on extra session.
r = await req("POST", `/sessions/${secondId}/tasks`, { token: hostToken2, body: { title: "Ручная задача" } });
check("S3-ABS-01", r.status === 404 || r.status === 405, `manual add endpoint absent status=${r.status}`);
r = await req("PATCH", `/sessions/${secondId}/tasks/${oneTask}`, { token: hostToken2, body: { position: 1 } });
check("S3-ABS-02", r.status === 404 || r.status === 405, `reorder endpoint absent status=${r.status}`);
r = await req("POST", `/sessions/${secondId}/tasks/${oneTask}/skip`, { token: hostToken2 });
check("S3-ABS-03", r.status === 404 || r.status === 405, `skip endpoint absent status=${r.status}`);
r = await req("DELETE", `/sessions/${secondId}/tasks/${oneTask}`, { token: hostToken2 });
check("S3-ABS-04", r.status === 404 || r.status === 405, `delete task endpoint absent status=${r.status}`);

// S3 path B probe: create session, start without import rejected (no empty active room)
r = await req("POST", "/sessions", { token: hostToken2, body: { name: "QA S3 путь B" } });
const pathBId = r.json.id;
r = await req("POST", `/sessions/${pathBId}/start`, { token: hostToken2 });
check("S3-ABS-05", r.status === 409 && r.json?.code === "INVALID_SESSION_STATE", `empty active room start rejected status=${r.status} code=${r.json?.code}`);
r = await req("POST", `/sessions/${pathBId}/tasks`, { token: hostToken2, body: { title: "Первая ручная" } });
check("S3-ABS-06", r.status === 404 || r.status === 405, `first manual task endpoint absent status=${r.status}`);

const summary = { date: new Date().toISOString(), commit: "5982a6233823f037603a388a4ca4c58c819710be", total: results.length, passed: results.filter(x => x.ok).length, failed: failures, results };
console.log(`SUMMARY: ${summary.passed}/${summary.total} passed, ${failures} failed`);
import { writeFile } from "node:fs/promises";
await writeFile("qa/sprint-3/evidence/api-checks.json", JSON.stringify(summary, null, 2));
process.exit(failures ? 1 : 0);
