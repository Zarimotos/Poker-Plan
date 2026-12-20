import { HubConnectionBuilder, LogLevel } from "@microsoft/signalr";
import type { HubConnection } from "@microsoft/signalr";
import { z } from "zod";
import { http } from "../api/client/http";
import { revisionSchema } from "../api/collaboration/room";

export type ConnectionState =
  "connecting" | "connected" | "reconnecting" | "disconnected" | "error";
const eventSchema = z.object({ sessionId: z.uuid(), revision: revisionSchema });
type Connection = Pick<
  HubConnection,
  | "on"
  | "off"
  | "onreconnecting"
  | "onreconnected"
  | "onclose"
  | "start"
  | "stop"
> & {
  invoke(methodName: string, sessionId: string): Promise<unknown>;
};
type Callbacks = {
  status(state: ConnectionState): void;
  changed(revision: number): void;
  subscribed(): void;
  verify(): void;
};

export function bindSessionConnection(
  connection: Connection,
  sessionId: string,
  callbacks: Callbacks,
) {
  let disposed = false;
  const status = (state: ConnectionState) => {
    if (!disposed) callbacks.status(state);
  };
  const changed = (value: unknown) => {
    const event = eventSchema.safeParse(value);
    if (!disposed && event.data?.sessionId === sessionId)
      callbacks.changed(event.data.revision);
  };
  async function subscribe() {
    try {
      await connection.invoke("Subscribe", sessionId);
      if (disposed) return;
      status("connected");
      callbacks.subscribed();
    } catch {
      if (disposed) return;
      status("error");
      callbacks.verify();
      dispose();
    }
  }
  function dispose() {
    disposed = true;
    connection.off("SessionChanged", changed);
    void connection.stop().catch(() => {});
  }

  connection.on("SessionChanged", changed);
  connection.onreconnecting(() => status("reconnecting"));
  connection.onreconnected(() => {
    if (!disposed) void subscribe();
  });
  connection.onclose(() => {
    status("disconnected");
    if (!disposed) callbacks.verify();
  });
  status("connecting");
  // Defer start so a StrictMode setup/cleanup probe never starts a transport.
  queueMicrotask(() => {
    if (disposed) return;
    void connection
      .start()
      .then(() => {
        if (!disposed) return subscribe();
      })
      .catch(() => {
        if (disposed) return;
        status("error");
        callbacks.verify();
        dispose();
      });
  });
  return dispose;
}

export function connectSession(
  sessionId: string,
  accessTokenFactory: () => Promise<string>,
  callbacks: Callbacks,
) {
  const connection = new HubConnectionBuilder()
    .withUrl(http.base + "/hubs/sessions", { accessTokenFactory })
    .withAutomaticReconnect([0, 2_000, 5_000, 10_000])
    .configureLogging(LogLevel.None)
    .build();
  return bindSessionConnection(connection, sessionId, callbacks);
}
