import { expect, it, vi } from "vitest";
import { preparingRoom } from "../fixtures/room";
import { bindSessionConnection } from "../src/realtime/session-connection";

function hub() {
  const events = {
    changed: (_payload: unknown) => {
      void _payload;
    },
    reconnecting: () => {},
    reconnected: () => {},
    closed: () => {},
  };
  return {
    events,
    connection: {
      on: vi.fn((_name, fn) => {
        events.changed = fn;
      }),
      off: vi.fn(),
      onreconnecting: vi.fn((fn) => {
        events.reconnecting = fn;
      }),
      onreconnected: vi.fn((fn) => {
        events.reconnected = fn;
      }),
      onclose: vi.fn((fn) => {
        events.closed = fn;
      }),
      start: vi.fn(async () => {}),
      stop: vi.fn(async () => {}),
      invoke: vi.fn(async () => undefined),
    },
  };
}

it("subscribes after start and reconnect, filters session events and stops on cleanup", async () => {
  const { events, connection } = hub();
  const callbacks = {
    status: vi.fn(),
    changed: vi.fn(),
    subscribed: vi.fn(),
    verify: vi.fn(),
  };
  const id = preparingRoom.sessionId;
  const dispose = bindSessionConnection(connection, id, callbacks);
  await vi.waitFor(() => expect(callbacks.subscribed).toHaveBeenCalledTimes(1));
  expect(connection.invoke).toHaveBeenCalledWith("Subscribe", id);
  events.changed({ sessionId: preparingRoom.host.id, revision: 6 });
  events.changed({ sessionId: id, revision: "wrong" });
  expect(callbacks.changed).not.toHaveBeenCalled();
  events.changed({ sessionId: id, revision: 5 });
  expect(callbacks.changed).toHaveBeenCalledExactlyOnceWith(5);
  events.reconnecting();
  expect(callbacks.status).toHaveBeenLastCalledWith("reconnecting");
  events.reconnected();
  await vi.waitFor(() => expect(callbacks.subscribed).toHaveBeenCalledTimes(2));
  expect(connection.invoke).toHaveBeenCalledTimes(2);
  dispose();
  expect(connection.off).toHaveBeenCalledExactlyOnceWith(
    "SessionChanged",
    events.changed,
  );
  expect(connection.stop).toHaveBeenCalled();
  events.reconnected();
  events.changed({ sessionId: id, revision: 9 });
  expect(connection.invoke).toHaveBeenCalledTimes(2);
  expect(callbacks.changed).toHaveBeenCalledTimes(1);
});

it("StrictMode cleanup before the first microtask prevents transport startup", async () => {
  const { connection } = hub();
  const callbacks = {
    status: vi.fn(),
    changed: vi.fn(),
    subscribed: vi.fn(),
    verify: vi.fn(),
  };
  bindSessionConnection(connection, preparingRoom.sessionId, callbacks)();
  await Promise.resolve();
  expect(connection.start).not.toHaveBeenCalled();
  expect(connection.stop).toHaveBeenCalledTimes(1);
});
