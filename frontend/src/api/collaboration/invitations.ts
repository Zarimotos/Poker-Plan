import { z } from "zod";
import { http } from "../client/http";
import { sessionStatusSchema } from "../sessions/sessions";

const inviteCode = z.string().regex(/^[A-Z]{6}$/);
const token = z.string().regex(/^[a-f0-9]{32}$/i);
const invitationSchema = z.object({
  inviteCode,
  invitePath: z.string().regex(/^\/join\/[a-f0-9]{32}$/i),
});
const previewSchema = z.object({
  sessionName: z.string(),
  hostName: z.string(),
  status: sessionStatusSchema,
  inviteToken: token,
});
const joinSchema = z.object({
  sessionId: z.uuid(),
  participantId: z.uuid(),
  participantToken: z.string().min(1),
  expiresIn: z.number().int().nonnegative(),
});
export const joinAttemptSchema = z.object({
  inviteToken: token,
  joinAttemptId: z.uuidv4(),
  displayName: z
    .string()
    .trim()
    .min(1)
    .max(100)
    .refine((name) => !name.includes("\0")),
});
export type JoinAttempt = z.infer<typeof joinAttemptSchema>;
export type InvitationPreview = z.infer<typeof previewSchema>;

export function parseInvitation(value: string) {
  const clean = value.trim().toUpperCase();
  if (token.safeParse(clean).success) return { inviteToken: clean };
  if (/^[A-Z]{3}-?[A-Z]{3}$/.test(clean))
    return { inviteCode: clean.replace("-", "") };
  return null;
}

export const invitationsApi = {
  create(token: string, id: string) {
    return http.request(`/sessions/${id}/invitations`, {
      token,
      method: "POST",
      schema: invitationSchema,
    });
  },
  preview(
    body: NonNullable<ReturnType<typeof parseInvitation>>,
    signal?: AbortSignal,
  ) {
    return http.request("/sessions/join/preview", {
      method: "POST",
      body,
      signal,
      schema: previewSchema,
    });
  },
  join(body: JoinAttempt) {
    return http.request("/sessions/join", {
      method: "POST",
      body,
      schema: joinSchema,
    });
  },
};
