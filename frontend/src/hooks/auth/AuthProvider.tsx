import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import type { PropsWithChildren } from "react";
import {
  authApi,
  loginInputSchema,
  registerInputSchema,
} from "../../api/auth/auth";
import type {
  HostProfile,
  LoginInput,
  RegisterInput,
} from "../../api/auth/auth";
import { ApiError } from "../../api/client/error";
import { AuthContext } from "./auth-context";
import type { AuthAction, AuthStatus } from "./auth-context";
import {
  readHostCredentials,
  writeHostCredentials,
} from "./host-session-storage";
import type { HostCredentials } from "./host-session-storage";

const profileKey = ["host", "profile"] as const;
const idleAction: AuthAction = { isPending: false, error: null };

function authRequired() {
  return new ApiError("client", "AUTH_REQUIRED", "Необходим вход.");
}

export function AuthProvider({ children }: PropsWithChildren) {
  const queryClient = useQueryClient();
  const [credentials, setCredentials] = useState(readHostCredentials);
  const currentCredentials = useRef(credentials);
  const pendingAction = useRef<AbortController | null>(null);
  const [action, setAction] = useState<
    (AuthAction & { kind: "login" | "register" }) | null
  >(null);

  const replaceCredentials = useCallback(
    (next: HostCredentials | null, profile?: HostProfile) => {
      currentCredentials.current = next;
      queryClient.clear();
      if (profile) queryClient.setQueryData(profileKey, profile);
      writeHostCredentials(next);
      setCredentials(next);
    },
    [queryClient],
  );

  const runAsHost = useCallback(
    async <T,>(operation: (token: string) => Promise<T>): Promise<T> => {
      if (!credentials || currentCredentials.current !== credentials)
        throw authRequired();
      if (credentials.expiresAt <= Date.now()) {
        replaceCredentials(null);
        throw authRequired();
      }
      try {
        const result = await operation(credentials.accessToken);
        if (currentCredentials.current !== credentials) throw authRequired();
        return result;
      } catch (error) {
        if (currentCredentials.current !== credentials) throw authRequired();
        if (error instanceof ApiError && error.status === 401)
          replaceCredentials(null);
        throw error;
      }
    },
    [credentials, replaceCredentials],
  );

  const profile = useQuery<HostProfile, ApiError>({
    queryKey: profileKey,
    queryFn: ({ signal }) =>
      runAsHost((token) => authApi.getProfile(token, signal)),
    enabled: credentials !== null,
  });

  useEffect(() => {
    if (!credentials) return;
    const delay = Math.min(
      Math.max(0, credentials.expiresAt - Date.now()),
      2_147_483_647,
    );
    const timeout = window.setTimeout(() => {
      if (currentCredentials.current === credentials) replaceCredentials(null);
    }, delay);
    return () => window.clearTimeout(timeout);
  }, [credentials, replaceCredentials]);

  useEffect(() => () => pendingAction.current?.abort(), []);

  async function runAuthAction(
    kind: "login" | "register",
    operation: (signal: AbortSignal) => Promise<HostProfile>,
  ) {
    if (pendingAction.current) {
      throw new ApiError(
        "client",
        "AUTH_PENDING",
        "Дождитесь завершения запроса.",
      );
    }
    const controller = new AbortController();
    pendingAction.current = controller;
    setAction({ kind, isPending: true, error: null });

    try {
      const user = await operation(controller.signal);
      if (pendingAction.current === controller)
        setAction({ kind, ...idleAction });
      return user;
    } catch (error) {
      if (controller.signal.aborted) throw error;
      const failure =
        error instanceof ApiError
          ? error
          : new ApiError(
              "client",
              "AUTH_FAILED",
              "Не удалось выполнить действие.",
            );
      setAction({ kind, isPending: false, error: failure });
      throw failure;
    } finally {
      if (pendingAction.current === controller) pendingAction.current = null;
    }
  }

  function login(input: LoginInput) {
    return runAuthAction("login", async (signal) => {
      const result = loginInputSchema.safeParse(input);
      if (!result.success) {
        throw new ApiError(
          "client",
          "INVALID_LOGIN_INPUT",
          "Укажите email и пароль.",
        );
      }
      const signedIn = await authApi
        .login(result.data, signal)
        .catch((error: unknown) => {
          if (error instanceof ApiError && error.status === 401) {
            throw new ApiError(
              "http",
              error.code,
              "Неверный email или пароль.",
              401,
            );
          }
          throw error;
        });
      const expiresAt = Date.now() + signedIn.expiresIn * 1000;
      signal.throwIfAborted();
      const next = { accessToken: signedIn.accessToken, expiresAt };
      writeHostCredentials(next);
      try {
        const user = await authApi.getProfile(next.accessToken, signal);
        signal.throwIfAborted();
        replaceCredentials(next, user);
        return user;
      } catch (error) {
        signal.throwIfAborted();
        replaceCredentials(
          error instanceof ApiError && error.status === 401 ? null : next,
        );
        throw error;
      }
    });
  }

  function register(input: RegisterInput) {
    return runAuthAction("register", (signal) => {
      const result = registerInputSchema.safeParse(input);
      if (!result.success) {
        throw new ApiError(
          "client",
          "INVALID_REGISTRATION_INPUT",
          "Укажите имя до 100 символов, email и пароль от 8 до 128 символов.",
        );
      }
      return authApi.register(result.data, signal);
    });
  }

  function logout() {
    pendingAction.current?.abort();
    pendingAction.current = null;
    setAction(null);
    replaceCredentials(null);
  }

  let status: AuthStatus = "anonymous";
  if (credentials) {
    status = profile.data
      ? "authenticated"
      : profile.isError
        ? "unavailable"
        : "checking";
  }

  return (
    <AuthContext.Provider
      value={{
        runAsHost,
        auth: {
          status,
          user: credentials ? (profile.data ?? null) : null,
          profileError: credentials ? profile.error : null,
          loginState: action?.kind === "login" ? action : idleAction,
          registerState: action?.kind === "register" ? action : idleAction,
          login,
          register,
          logout,
          async refreshProfile() {
            if (currentCredentials.current) await profile.refetch();
          },
        },
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}
