import { z } from "zod";
import { http } from "../client/http";
import { sessionStatusSchema } from "../sessions/sessions";
import { availability, taskSchema } from "../sessions/workflow";

export const revisionSchema = z.number().int().nonnegative();
export const roleSchema = z.enum(["HOST", "PARTICIPANT"]);
const person = z.object({ id: z.uuid(), displayName: z.string() });
const phase = z.enum(["VOTING", "REVEALED", "FINALIZED"]);
const roundIdentity = z.object({ id: z.uuid(), taskId: z.uuid() });

export const roomSchema = z
  .object({
    sessionId: z.uuid(),
    sessionName: z.string(),
    status: sessionStatusSchema,
    revision: revisionSchema,
    role: roleSchema,
    participantId: z.uuid(),
    host: person,
    progress: z.object({
      totalTasks: revisionSchema,
      estimatedTasks: revisionSchema,
    }),
    queue: availability.optional(),
    tasks: z
      .array(
        taskSchema.pick({
          id: true,
          externalId: true,
          title: true,
          position: true,
          isManual: true,
          wasSkipped: true,
          finalStoryPoints: true,
          status: true,
        }),
      )
      .optional(),
    history: z
      .object({
        status: z.enum(["unavailable", "updating", "ready", "error"]),
        version: revisionSchema,
        revision: revisionSchema,
        errorCode: z.string().nullable(),
        pendingUntil: z.string().nullable(),
        canUpload: z.boolean(),
        canDelete: z.boolean(),
      })
      .optional(),
    currentTask: taskSchema.nullable(),
    storyPointScale: z.array(z.number()).min(1),
    participants: z.array(
      person.extend({ role: roleSchema, hasVoted: z.boolean() }),
    ),
    round: roundIdentity
      .extend({
        phase,
        ownVote: z.number().nullable(),
        votes: z
          .array(z.object({ participantId: z.uuid(), storyPoints: z.number() }))
          .nullable(),
        statistics: z
          .object({
            voteCount: revisionSchema,
            min: z.number(),
            max: z.number(),
            average: z.number(),
          })
          .nullable(),
        finalStoryPoints: z.number().nullable(),
      })
      .nullable(),
    lastCompletedRound: roundIdentity
      .extend({ phase: z.literal("FINALIZED"), finalStoryPoints: z.number() })
      .nullable(),
    canOpenRound: z.boolean(),
  })
  .refine(
    (room) =>
      !room.round ||
      (room.round.taskId === room.currentTask?.id &&
        (room.round.phase !== "VOTING" ||
          (room.round.votes === null && room.round.statistics === null))),
  );

export type RoomSnapshot = z.infer<typeof roomSchema>;
export type RoomRole = z.infer<typeof roleSchema>;

const revision = z.object({ revision: revisionSchema });
export const roomApi = {
  state(token: string, id: string, signal?: AbortSignal) {
    return http.request(`/sessions/${id}/state`, {
      token,
      signal,
      schema: roomSchema,
    });
  },
  open(token: string, id: string, taskId: string, expectedRevision?: number) {
    return http.request(`/sessions/${id}/rounds`, {
      token,
      method: "POST",
      body: { taskId, expectedRevision },
      schema: revision.extend({ roundId: z.uuid() }),
    });
  },
  vote(token: string, id: string, roundId: string, storyPoints: number) {
    return http.request(`/sessions/${id}/rounds/${roundId}/vote`, {
      token,
      method: "PUT",
      body: { storyPoints },
      schema: revision.extend({ ownVote: z.number() }),
    });
  },
  reveal(token: string, id: string, roundId: string) {
    return http.request(`/sessions/${id}/rounds/${roundId}/reveal`, {
      token,
      method: "POST",
      schema: revision.extend({ phase }),
    });
  },
  finalize(token: string, id: string, roundId: string, storyPoints: number) {
    return http.request(`/sessions/${id}/rounds/${roundId}/finalize`, {
      token,
      method: "POST",
      body: { storyPoints },
      schema: revision.extend({ phase, finalStoryPoints: z.number() }),
    });
  },
};
