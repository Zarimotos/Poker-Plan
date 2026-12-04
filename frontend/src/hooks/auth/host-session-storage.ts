import { z } from "zod";

const key = "planning-poker.host-auth.v1";
const storedCredentialsSchema = z.object({
  accessToken: z.string().regex(/^\S+$/),
  refreshToken: z.string().min(1).optional(),
  uncertainRefreshes: z.literal(1).optional(),
  expiresAt: z.number().int().positive(),
});

export type HostCredentials = z.infer<typeof storedCredentialsSchema>;

export function readHostCredentials(): HostCredentials | null {
  try {
    const value = sessionStorage.getItem(key);
    if (!value) return null;

    const result = storedCredentialsSchema.safeParse(JSON.parse(value));
    if (
      result.success &&
      (result.data.refreshToken || result.data.expiresAt > Date.now())
    )
      return result.data;
  } catch {
    // A corrupt entry or unavailable storage leaves the host signed out on reload.
  }
  writeHostCredentials(null);
  return null;
}

export function writeHostCredentials(credentials: HostCredentials | null) {
  try {
    if (credentials) sessionStorage.setItem(key, JSON.stringify(credentials));
    else sessionStorage.removeItem(key);
  } catch {
    // The active React session still works when storage is blocked.
  }
}
