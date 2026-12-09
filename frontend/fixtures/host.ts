import type { HostProfile } from "../src/hooks/auth/useAuth";
import type { Session, SessionStatus } from "../src/hooks/sessions/useSession";

export const hostProfile = {
  id: "7cda583b-8e56-4a32-a9ce-ffdbd296729c",
  displayName: "Алексей Орлов",
  email: "host@example.test",
} satisfies HostProfile;

const createdSession = {
  id: "152bbaaa-1683-4837-afbb-d9906b8dcac1",
  name: "Оценка задач спринта",
  hostName: hostProfile.displayName,
  ownerId: hostProfile.id,
  status: "CREATED",
  createdAt: "2026-11-30T09:00:00+00:00",
  updatedAt: "2026-11-30T09:00:00+00:00",
} satisfies Session;

export const sessionFixtures: Record<SessionStatus, Session> = {
  CREATED: createdSession,
  TASKS_IMPORTED: { ...createdSession, status: "TASKS_IMPORTED" },
  IN_PROGRESS: { ...createdSession, status: "IN_PROGRESS" },
  COMPLETED: { ...createdSession, status: "COMPLETED" },
};
