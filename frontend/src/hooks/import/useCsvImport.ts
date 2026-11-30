import { useEffect, useRef, useState } from "react";
import { ApiError, isTemporaryFailure } from "../../api/client/error";
import { csvApi, requiredColumnRoles } from "../../api/import/csv";
import type {
  ColumnMapping,
  CsvPreview,
  CsvUpload,
} from "../../api/import/csv";
import { useSessionScope } from "../sessions/useSessionScope";

export { columnRoles, requiredColumnRoles } from "../../api/import/csv";
export type {
  ColumnMapping,
  ColumnRole,
  CsvImportResult,
  CsvPreview,
  CsvUpload,
} from "../../api/import/csv";

type Operation = "upload" | "validate" | "confirm" | "cancel";
type Draft = {
  file: CsvUpload | null;
  mapping: ColumnMapping[];
  preview: CsvPreview | null;
  confirmationUncertain: boolean;
};
const empty: Draft = {
  file: null,
  mapping: [],
  preview: null,
  confirmationUncertain: false,
};
const badMapping = (message: string) =>
  new ApiError("client", "INVALID_MAPPING", message);
const isOutcomeUncertain = (error: unknown) =>
  isTemporaryFailure(error) ||
  (error instanceof ApiError && error.kind === "invalid-response");

function checkedMapping(draft: Draft & { file: CsvUpload }) {
  const indices = new Set<number>();
  const roles = new Set<string>();
  const attributes = new Set<string>();
  const mapping = draft.mapping.map(({ role, columnIndex, attributeName }) => {
    if (
      !draft.file.columns.some((column) => column.index === columnIndex) ||
      indices.has(columnIndex)
    ) {
      throw badMapping("Назначьте каждой колонке не более одной роли.");
    }
    indices.add(columnIndex);
    if (role === "ATTRIBUTE") {
      const name = attributeName?.trim();
      if (!name || attributes.has(name)) {
        throw badMapping(
          "Укажите непустые уникальные названия дополнительных полей.",
        );
      }
      attributes.add(name);
      return { role, columnIndex, attributeName: name };
    }
    if (roles.has(role))
      throw badMapping("Укажите каждое назначение не более одного раза.");
    roles.add(role);
    return { role, columnIndex };
  });
  if (requiredColumnRoles.some((role) => !roles.has(role))) {
    throw badMapping(
      "Назначьте ID задачи, заголовок и колонку итоговых SP. Если колонки SP нет, добавьте её в CSV и загрузите файл снова.",
    );
  }
  return mapping;
}

export function useCsvImport(sessionId: string | undefined) {
  const scope = useSessionScope(sessionId);
  const scopeId = JSON.stringify([scope.hostId, scope.id]);
  const [state, setState] = useState<{
    scopeId: string;
    draft: Draft;
    pending: Operation | null;
    error: ApiError | null;
  }>();
  const local = state?.scopeId === scopeId ? state : undefined;
  const draft = local?.draft ?? empty;
  const pending = local?.pending ?? null;
  const readable = !!scope.session.data;
  const available = scope.session.data?.status === "CREATED";
  const stage =
    !readable || !draft.file ? "select" : draft.preview ? "preview" : "mapping";
  const active = useRef<{
    scopeId: string;
    controller: AbortController;
  } | null>(null);

  useEffect(
    () => () => {
      if (active.current?.scopeId === scopeId) {
        active.current.controller.abort();
        active.current = null;
      }
    },
    [scopeId],
  );

  function update(
    next: Draft,
    operation: Operation | null,
    error: ApiError | null = null,
  ) {
    setState({ scopeId, draft: next, pending: operation, error });
  }

  async function run<T>(
    operation: Operation,
    initial: Draft,
    perform: (signal: AbortSignal) => Promise<{ result: T; draft: Draft }>,
  ) {
    if (active.current)
      throw new ApiError(
        "client",
        "CSV_PENDING",
        "Дождитесь завершения операции импорта.",
      );
    const assertAccess = scope.captureAccess();
    const controller = new AbortController();
    const action = { scopeId, controller };
    active.current = action;
    update(initial, operation);
    try {
      const response = await perform(controller.signal);
      controller.signal.throwIfAborted();
      assertAccess();
      if (active.current === action) update(response.draft, null);
      if (operation === "confirm")
        void scope.refreshRelated(["queue", "summary"]);
      return response.result;
    } catch (error) {
      if (controller.signal.aborted || active.current !== action) throw error;
      let caught = error;
      try {
        assertAccess();
      } catch (accessError) {
        caught = accessError;
      }
      const failure =
        caught instanceof ApiError
          ? caught
          : new ApiError(
              "client",
              "CSV_FAILED",
              "Не удалось выполнить операцию импорта.",
            );
      const stale = failure.status === 409 && failure.code === "STALE_PREVIEW";
      let next = initial;
      if (
        stale ||
        failure.code === "ALREADY_IMPORTED" ||
        failure.code === "SESSION_ACCESS_CHANGED"
      )
        next = empty;
      if (operation === "confirm" && isOutcomeUncertain(failure)) {
        next = { ...initial, confirmationUncertain: true };
      }
      if (
        stale ||
        failure.code === "ALREADY_IMPORTED" ||
        (operation === "confirm" && isOutcomeUncertain(failure))
      ) {
        void scope.refreshRelated(["queue", "summary"]);
      }
      update(next, null, failure);
      throw failure;
    } finally {
      if (active.current === action) active.current = null;
    }
  }

  function requireDraft() {
    if (!draft.file)
      throw new ApiError("client", "NO_CSV_PREVIEW", "Сначала загрузите CSV.");
    return draft.file;
  }

  const requireEditable = () => {
    if (draft.confirmationUncertain) {
      throw new ApiError(
        "client",
        "CSV_CONFIRMATION_UNCERTAIN",
        "Сначала повторите подтверждение того же предпросмотра.",
      );
    }
  };
  const requireImportable = (status: string) => {
    if (status !== "CREATED")
      throw new ApiError(
        "client",
        "CSV_IMPORT_UNAVAILABLE",
        "Импорт доступен до загрузки первой очереди.",
      );
  };

  return {
    stage,
    file: readable ? draft.file : null,
    mapping: readable ? draft.mapping : [],
    preview: readable ? draft.preview : null,
    pending,
    error: readable
      ? (local?.error ?? scope.session.error)
      : scope.session.error,
    confirmationUncertain: readable && draft.confirmationUncertain,
    canEdit:
      available &&
      !scope.session.error &&
      !scope.session.isRefreshing &&
      !pending &&
      !draft.confirmationUncertain,
    canConfirm:
      readable &&
      !scope.session.error &&
      !scope.session.isRefreshing &&
      (available || draft.confirmationUncertain) &&
      !pending &&
      (draft.preview?.validTasks ?? 0) > 0,
    upload(file: File) {
      return run(
        "upload",
        draft.confirmationUncertain ? draft : empty,
        async (signal) => {
          requireEditable();
          const result = await scope.command((token, id, session) => {
            requireImportable(session.status);
            return csvApi.upload(token, id, file, signal);
          });
          return { result, draft: { ...empty, file: result } };
        },
      );
    },
    setMapping(mapping: ColumnMapping[]) {
      if (
        !available ||
        active.current ||
        draft.confirmationUncertain ||
        !draft.file
      )
        return;
      update(
        {
          ...draft,
          mapping: mapping.map((column) => ({ ...column })),
          preview: null,
        },
        null,
      );
    },
    validate() {
      return run("validate", { ...draft, preview: null }, async (signal) => {
        requireEditable();
        const file = requireDraft();
        const mapping = checkedMapping({ ...draft, file });
        const result = await scope.command((token, id, session) => {
          requireImportable(session.status);
          return csvApi.validate(token, id, file.previewId, mapping, signal);
        });
        return {
          result,
          draft: {
            ...draft,
            file: { ...file, previewId: result.previewId },
            preview: result,
          },
        };
      });
    },
    confirm() {
      return run("confirm", draft, async (signal) => {
        const { preview } = draft;
        if (!preview || preview.validTasks === 0)
          throw new ApiError(
            "client",
            "NO_VALID_TASKS",
            "Нужен актуальный предпросмотр с корректными задачами.",
          );
        const result = await scope.command((token, id, session) => {
          if (!draft.confirmationUncertain) requireImportable(session.status);
          return csvApi.confirm(token, id, preview.previewId, signal);
        });
        return { result, draft: empty };
      });
    },
    cancel() {
      return run("cancel", draft, async (signal) => {
        requireEditable();
        const file = requireDraft();
        await scope.command((token, id, session) => {
          requireImportable(session.status);
          return csvApi.cancel(token, id, file.previewId, signal);
        });
        return { result: undefined, draft: empty };
      });
    },
  };
}
