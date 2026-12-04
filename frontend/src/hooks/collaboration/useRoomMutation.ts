import { useMutation } from "@tanstack/react-query";
import type { RoomContract } from "./useRoom";

export function useRoomMutation<Input, Output>(
  room: RoomContract,
  execute: (input: Input) => Promise<Output>,
) {
  const mutation = useMutation({
    mutationFn: (operation: {
      scope: RoomContract["key"];
      input: Input;
      execute: typeof execute;
    }) => operation.execute(operation.input),
  });
  const current = mutation.variables?.scope === room.key && !room.denied;
  return {
    data: current ? mutation.data : undefined,
    error: current ? mutation.error : null,
    isPending: current && mutation.isPending,
    variables: current ? mutation.variables?.input : undefined,
    mutateAsync: (input: Input) =>
      mutation.mutateAsync({ scope: room.key, input, execute }),
  };
}
