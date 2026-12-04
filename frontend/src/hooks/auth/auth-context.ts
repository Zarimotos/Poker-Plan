import { createContext, useContext } from "react";
import type {
  HostProfile,
  LoginInput,
  RegisterInput,
} from "../../api/auth/auth";
import type { ApiError } from "../../api/client/error";

export interface AuthAction {
  isPending: boolean;
  error: ApiError | null;
}

export type AuthStatus =
  "anonymous" | "checking" | "authenticated" | "unavailable";

export interface AuthContract {
  status: AuthStatus;
  user: HostProfile | null;
  profileError: ApiError | null;
  loginState: AuthAction;
  registerState: AuthAction;
  login(input: LoginInput): Promise<HostProfile>;
  register(input: RegisterInput): Promise<HostProfile>;
  logout(): void;
  refreshProfile(): Promise<void>;
}

interface AuthContextValue {
  auth: AuthContract;
  runAsHost<T>(operation: (token: string) => Promise<T>): Promise<T>;
  hostConnectionVersion: number;
}

export const AuthContext = createContext<AuthContextValue | null>(null);

export function useAuthContext(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) throw new Error("AuthProvider is required.");
  return context;
}
