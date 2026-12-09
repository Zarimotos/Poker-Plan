import { useAuthContext } from "./auth-context";

export type { AuthAction, AuthContract, AuthStatus } from "./auth-context";
export type {
  HostProfile,
  LoginInput,
  RegisterInput,
} from "../../api/auth/auth";

export function useAuth() {
  return useAuthContext().auth;
}
