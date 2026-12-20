import { useMutation } from "@tanstack/react-query";
import { ApiError } from "../../api/client/error";
import {
  invitationsApi,
  parseInvitation,
} from "../../api/collaboration/invitations";
import { connectGuest, existingGuest, readJoinAttempt } from "./guest-access";

export function useJoin() {
  const preview = useMutation({
    mutationFn: async (value: string) => {
      const invitation = parseInvitation(value);
      if (!invitation)
        throw new ApiError(
          "client",
          "INVALID_INVITE",
          "Введите шестибуквенный код или откройте ссылку приглашения.",
        );
      return invitationsApi.preview(invitation);
    },
  });
  const join = useMutation({
    mutationFn: ({ token, name }: { token: string; name: string }) =>
      connectGuest(token, name),
  });
  const attempt = preview.data && readJoinAttempt(preview.data.inviteToken);
  return {
    preview: preview.data
      ? {
          sessionName: preview.data.sessionName,
          hostName: preview.data.hostName,
          status: preview.data.status,
        }
      : undefined,
    isPreviewing: preview.isPending,
    isJoining: join.isPending,
    error: join.error ?? preview.error,
    recoveryName: attempt?.displayName,
    async lookup(value: string) {
      join.reset();
      const result = await preview.mutateAsync(value);
      return existingGuest(result.inviteToken)?.sessionId;
    },
    resetPreview() {
      preview.reset();
      join.reset();
    },
    existingRoom(value: string) {
      const token = parseInvitation(value)?.inviteToken;
      return token ? existingGuest(token)?.sessionId : undefined;
    },
    join(name: string) {
      const token = preview.data?.inviteToken;
      if (!token)
        throw new ApiError(
          "client",
          "INVITE_PREVIEW_REQUIRED",
          "Сначала проверьте приглашение.",
        );
      return join.mutateAsync({ token, name });
    },
    recover() {
      if (!attempt)
        throw new ApiError(
          "client",
          "JOIN_RECOVERY_MISSING",
          "Попытка подключения отсутствует.",
        );
      return join.mutateAsync({
        token: attempt.inviteToken,
        name: attempt.displayName,
      });
    },
  };
}
