import { z } from "zod";
import { ApiError, isOutcomeUncertain } from "../../api/client/error";
import {
  invitationsApi,
  joinAttemptSchema,
} from "../../api/collaboration/invitations";
import type { JoinAttempt } from "../../api/collaboration/invitations";

const prefix = "planning-poker.guest.v1.";
const schema = z.object({
  sessionId: z.uuid(),
  participantId: z.uuid(),
  participantToken: z.string().min(1),
  expiresAt: z.number().positive(),
  inviteToken: z.string().regex(/^[a-f0-9]{32}$/i),
});

const memory = new Map<string, string | null>();
function read(key: string) {
  if (memory.has(key)) return memory.get(key) ?? null;
  try {
    return sessionStorage.getItem(prefix + key);
  } catch {
    return null;
  }
}
function write(key: string, value: string | null) {
  memory.set(key, value);
  try {
    if (value === null) sessionStorage.removeItem(prefix + key);
    else sessionStorage.setItem(prefix + key, value);
  } catch {
    // Recovery remains available within this page when storage is disabled.
  }
}

function parse<T>(key: string, type: z.ZodType<T>) {
  try {
    return type.safeParse(JSON.parse(read(key) ?? "null")).data;
  } catch {
    return undefined;
  }
}

export function readGuest(sessionId: string) {
  const guest = parse(sessionId, schema);
  return guest?.sessionId === sessionId ? guest : undefined;
}

export function existingGuest(inviteToken: string) {
  const id = read("invite." + inviteToken.toUpperCase());
  if (!id) return undefined;
  const guest = readGuest(id);
  return guest && guest.expiresAt > Date.now() ? guest : undefined;
}

export function forgetGuest(
  identity: NonNullable<ReturnType<typeof readGuest>>,
) {
  const current = readGuest(identity.sessionId);
  if (
    current?.participantId !== identity.participantId ||
    current.participantToken !== identity.participantToken
  )
    return;
  write(identity.sessionId, null);
}

export function readJoinAttempt() {
  return parse("attempt", joinAttemptSchema);
}

let joining = false;
export async function connectGuest(inviteToken: string, displayName: string) {
  if (joining)
    throw new ApiError(
      "client",
      "JOIN_PENDING",
      "Подключение уже выполняется.",
    );
  const saved = readJoinAttempt();
  if (
    saved &&
    (inviteToken !== saved.inviteToken ||
      displayName.trim() !== saved.displayName)
  ) {
    throw new ApiError(
      "client",
      "JOIN_RECOVERY_REQUIRED",
      "Сначала восстановите предыдущую попытку подключения.",
    );
  }
  const guest = existingGuest(inviteToken);
  if (guest) return guest.sessionId;

  const attempt =
    saved ??
    joinAttemptSchema.safeParse({
      inviteToken,
      displayName,
      joinAttemptId: crypto.randomUUID(),
    }).data;
  if (!attempt)
    throw new ApiError(
      "client",
      "INVALID_DISPLAY_NAME",
      "Укажите имя до 100 символов.",
    );
  return sendJoin(attempt);
}

async function sendJoin(attempt: JoinAttempt) {
  joining = true;
  write("attempt", JSON.stringify(attempt));
  try {
    const result = await invitationsApi.join(attempt);
    const guest = {
      ...result,
      expiresAt: Date.now() + result.expiresIn * 1000,
      inviteToken: attempt.inviteToken,
    };
    write(result.sessionId, JSON.stringify(guest));
    write("invite." + attempt.inviteToken.toUpperCase(), guest.sessionId);
    write("attempt", null);
    return guest.sessionId;
  } catch (error) {
    if (
      !isOutcomeUncertain(error) &&
      !(error instanceof ApiError && error.status === 429)
    )
      write("attempt", null);
    throw error;
  } finally {
    joining = false;
  }
}

export function guestToken(sessionId: string, participantId: string) {
  const guest = readGuest(sessionId);
  if (
    !guest ||
    guest.participantId !== participantId ||
    guest.expiresAt <= Date.now()
  ) {
    throw new ApiError(
      "client",
      "GUEST_ACCESS_EXPIRED",
      "Гостевой доступ отсутствует или истёк.",
      401,
    );
  }
  return guest.participantToken;
}
