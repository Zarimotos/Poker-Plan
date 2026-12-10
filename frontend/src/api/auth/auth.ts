import { z } from "zod";
import { http } from "../client/http";

const hostProfileSchema = z.object({
  id: z.uuid(),
  displayName: z.string(),
  email: z.string(),
});

const loginResponseSchema = z.object({
  tokenType: z.literal("Bearer"),
  accessToken: z.string().min(1),
  refreshToken: z.string().min(1),
  expiresIn: z.number().int().positive(),
});

const emailSchema = z.string().trim().min(1).max(254);
const passwordSchema = z.string().min(1).max(128);

export const loginInputSchema = z.object({
  email: emailSchema,
  password: passwordSchema,
});

export const registerInputSchema = loginInputSchema.extend({
  displayName: z.string().trim().min(1).max(100),
  password: z.string().min(8).max(128),
});

export type HostProfile = z.infer<typeof hostProfileSchema>;
export type LoginInput = z.input<typeof loginInputSchema>;
export type RegisterInput = z.input<typeof registerInputSchema>;

export const authApi = {
  refresh(refreshToken: string) {
    return http.request("/auth/refresh", {
      method: "POST",
      body: { refreshToken },
      schema: loginResponseSchema,
    });
  },
  login(input: LoginInput, signal: AbortSignal) {
    return http.request("/auth/login", {
      method: "POST",
      body: input,
      signal,
      schema: loginResponseSchema,
    });
  },
  register(input: RegisterInput, signal: AbortSignal) {
    return http.request("/auth/register", {
      method: "POST",
      body: input,
      signal,
      schema: hostProfileSchema,
    });
  },
  getProfile(token: string, signal: AbortSignal) {
    return http.request("/auth/me", {
      token,
      signal,
      schema: hostProfileSchema,
    });
  },
};
