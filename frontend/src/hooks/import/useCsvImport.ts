import { skipToken, useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import {
  ApiError,
  isOutcomeUncertain,
  isUnavailable,
} from "../../api/client/error";
import { csvApi, requiredColumnRoles } from "../../api/import/csv";
import type {
  ColumnMapping,
  CsvPreview,
  CsvUpload,
  ServerCsvDraft,
} from "../../api/import/csv";
import { useSessionScope } from "../sessions/useSessionScope";
import { readCsvCheckpoint, writeCsvCheckpoint } from "./csv-recovery";
import type { CsvCheckpoint } from "./csv-recovery";

export { columnRoles, requiredColumnRoles } from "../../api/import/csv";
export type {
  ColumnMapping,
  ColumnRole,
  CsvImportResult,
  CsvPreview,
  CsvUpload,
  ServerCsvDraft,
} from "../../api/import/csv";

type Operation = "upload" | "validate" | "confirm" | "cancel";
type Recovery = "revalidate" | "confirm" | "restart" | null;
type Draft = {
  file: CsvUpload | null;
  mapping: ColumnMapping[];
  preview: CsvPreview | null;
  recovery: Recovery;
  dirty?: boolean;
};
type ImportState = {
  draft: Draft;
  pending: Operation | null;
  error: ApiError | null;
  checkpointSaved: boolean;
};
const empty: Draft = {
  file: null,
  mapping: [],
  preview: null,
  recovery: null,
};
const badMapping = (message: string) =>
  new ApiError("client", "INVALID_MAPPING", message);
function checkpointOf(draft: Draft): CsvCheckpoint | null {
  if (draft.recovery === "restart") return { kind: "restart" };
  if (!draft.file) return null;
  return {
    kind: draft.recovery ?? (draft.preview ? "revalidate" : "mapping"),
    file: draft.file,
    mapping: draft.mapping,
  };
}

function restoreDraft(checkpoint: CsvCheckpoint): Draft {
  if (checkpoint.kind === "restart") return { ...empty, recovery: "restart" };
  return {
    ...empty,
    file: checkpoint.file,
    mapping: checkpoint.mapping,
    recovery: checkpoint.kind === "mapping" ? null : checkpoint.kind,
    dirty: checkpoint.kind === "mapping",
  };
}

export function mergeCsvDraft(
  server: ServerCsvDraft | null,
  local?: Draft,
): Draft {
  if (!server) return empty;
  if (local?.dirty && local.file?.previewId === server.previewId) {
    return { ...local, file: server, preview: null, recovery: null };
  }
  return {
    ...empty,
    file: server,
    mapping: server.mapping ?? [],
    preview: server.preview,
  };
}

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
  const { hostId, id, queryClient } = scope;
  // Keep the draft for the lifetime of the authenticated query cache.
  const key = ["host", hostId, "csv-import", id] as const;
  const { data: local } = useQuery<ImportState>({
    queryKey: key,
    queryFn: skipToken,
    gcTime: Infinity,
    initialData: () => {
      const saved = hostId && id ? readCsvCheckpoint(hostId, id) : undefined;
      if (saved)
        return {
          draft: restoreDraft(saved),
          pending: null,
          error: null,
          checkpointSaved: true,
        };
    },
  });
  const draft = local?.draft ?? empty;
  const pending = local?.pending ?? null;
  const readable = !!scope.session.data;
  const draftRead = useQuery<boolean, ApiError>({
    queryKey: [...scope.key, "csv-server-draft"],
    enabled: scope.session.data?.status === "CREATED" && !!id,
    queryFn: async ({ signal }) => {
      if (!id)
        throw new ApiError(
          "client",
          "INVALID_SESSION_ID",
          "Укажите ID сессии.",
        );
      const assertAccess = scope.captureAccess();
      const serverDraft = await scope.runAsHost((token) =>
        csvApi.read(token, id, signal),
      );
      signal.throwIfAborted();
      assertAccess();
      const current = queryClient.getQueryData<ImportState>(key);
      if (!current?.pending) {
        update(mergeCsvDraft(serverDraft, current?.draft), current?.error);
      }
      return true;
    },
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: false,
    staleTime: 0,
  });
  const draftReadError = draftRead.error;
  const serverDraftLoading = draftRead.isFetching;

  useEffect(() => {
    if (
      draftReadError instanceof ApiError &&
      (draftReadError.status === 403 ||
        draftReadError.code === "SESSION_NOT_FOUND")
    ) {
      void queryClient.invalidateQueries({
        queryKey: ["host", hostId, "sessions", id],
        exact: true,
      });
    }
  }, [draftReadError, queryClient, hostId, id]);
  const available = scope.session.data?.status === "CREATED";
  const confirmationUncertain = draft.recovery === "confirm";
  const accessibleDraft =
    readable && available && !!draftRead.data && !draftReadError;
  const stage =
    !accessibleDraft || !draft.file
      ? "select"
      : draft.preview
        ? "preview"
        : "mapping";
  const discard =
    isUnavailable(scope.session.error) ||
    (readable && !available && !scope.session.error);

  useEffect(() => {
    if (!discard || !hostId || !id || pending) return;
    writeCsvCheckpoint(hostId, id, null);
    queryClient.setQueryData<ImportState>(
      ["host", hostId, "csv-import", id],
      (state) => (state ? { ...state, draft: empty } : state),
    );
  }, [discard, hostId, id, pending, queryClient]);

  function update(next: Draft, error: ApiError | null = null) {
    const checkpointSaved =
      !!hostId && !!id && writeCsvCheckpoint(hostId, id, checkpointOf(next));
    queryClient.setQueryData<ImportState>(key, {
      draft: next,
      pending: null,
      error,
      checkpointSaved,
    });
  }

  async function run<T>(
    operation: Operation,
    perform: (
      draft: Draft,
      start: (submitted?: Draft) => void,
    ) => Promise<{ result: T; draft: Draft }>,
  ) {
    const current = queryClient.getQueryData<ImportState>(key);
    if (current?.pending)
      throw new ApiError(
        "client",
        "CSV_PENDING",
        "Дождитесь завершения операции импорта.",
      );
    if (
      !draftRead.data ||
      serverDraftLoading ||
      draftReadError ||
      current?.draft.recovery === "restart" ||
      current?.draft.recovery === "confirm"
    )
      throw new ApiError(
        "client",
        "CSV_DRAFT_READ_REQUIRED",
        "Сначала проверьте состояние черновика.",
      );
    const assertAccess = scope.captureAccess();
    const initial = current?.draft ?? empty;
    let dispatched = false;
    let uncertainDraft: Draft =
      operation === "confirm"
        ? { ...initial, recovery: "confirm" }
        : { ...empty, recovery: "restart" };
    function start(submitted?: Draft) {
      if (submitted) uncertainDraft = submitted;
      dispatched = true;
      // Reload may interrupt receipt of a response after the server commits.
      if (hostId && id)
        writeCsvCheckpoint(hostId, id, checkpointOf(uncertainDraft));
    }
    const operationState = queryClient.setQueryData<ImportState>(key, {
      draft: initial,
      pending: operation,
      error: null,
      checkpointSaved: false,
    });
    try {
      const response = await perform(initial, start);
      assertAccess();
      update(response.draft);
      if (operation === "confirm")
        await scope.refreshRelated(["queue", "summary"]);
      return response.result;
    } catch (error) {
      const failure =
        error instanceof ApiError
          ? error
          : new ApiError(
              "client",
              "CSV_FAILED",
              "Не удалось выполнить операцию импорта.",
            );
      if (failure.status === 403 || failure.code === "SESSION_NOT_FOUND") {
        update(empty, failure);
        throw failure;
      }
      try {
        assertAccess();
      } catch (accessError) {
        if (queryClient.getQueryData(key) === operationState)
          update(empty, failure);
        throw accessError;
      }
      const stale = failure.status === 409 && failure.code === "STALE_PREVIEW";
      const alreadyImported = failure.code === "ALREADY_IMPORTED";
      const uncertain = dispatched && isOutcomeUncertain(failure);
      let next = alreadyImported ? empty : uncertain ? uncertainDraft : initial;
      if (stale || alreadyImported || uncertain) {
        await scope.refreshRelated(["queue", "summary"], false);
        try {
          assertAccess();
          const session = await scope.session.refresh();
          assertAccess();
          if (session?.status !== "CREATED") {
            next = empty;
          } else if (id) {
            const recovered = await scope.runAsHost((token) =>
              csvApi.read(token, id),
            );
            assertAccess();
            next = mergeCsvDraft(
              recovered,
              operation === "validate" && uncertain
                ? uncertainDraft
                : undefined,
            );
          }
        } catch {
          next = uncertain ? uncertainDraft : { ...empty, recovery: "restart" };
        }
      }
      if (queryClient.getQueryData(key) === operationState)
        update(next, failure);
      throw failure;
    }
  }

  function requireDraft(draft: Draft) {
    if (!draft.file)
      throw new ApiError("client", "NO_CSV_PREVIEW", "Сначала загрузите CSV.");
    return draft.file;
  }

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
    file: accessibleDraft ? draft.file : null,
    mapping: accessibleDraft ? draft.mapping : [],
    preview: accessibleDraft ? draft.preview : null,
    pending,
    isRestoring: serverDraftLoading,
    async refreshDraft() {
      const session = await scope.session.refresh();
      if (session?.status === "CREATED")
        await draftRead.refetch({ throwOnError: true });
    },
    error: readable
      ? (local?.error ?? draftReadError ?? scope.session.error)
      : scope.session.error,
    recovery: accessibleDraft ? draft.recovery : null,
    confirmationUncertain: readable && confirmationUncertain,
    hasDraft: accessibleDraft && (!!draft.file || !!pending),
    shouldWarnBeforeUnload:
      accessibleDraft &&
      (!!pending ||
        !!draft.dirty ||
        !!draft.preview ||
        (!!draft.file && !local?.checkpointSaved)),
    canEdit:
      available &&
      !scope.session.error &&
      !scope.session.isRefreshing &&
      !!draftRead.data &&
      !serverDraftLoading &&
      !draftReadError &&
      draft.recovery !== "restart" &&
      !pending &&
      !confirmationUncertain,
    canConfirm:
      readable &&
      !scope.session.error &&
      !scope.session.isRefreshing &&
      !!draftRead.data &&
      !serverDraftLoading &&
      !draftReadError &&
      available &&
      !draft.recovery &&
      !pending &&
      (draft.preview?.validTasks ?? 0) > 0,
    upload(file: File) {
      return run("upload", async (_draft, start) => {
        const result = await scope.command((token, id, session) => {
          requireImportable(session.status);
          start();
          return csvApi.upload(token, id, file);
        });
        return { result, draft: { ...empty, file: result } };
      });
    },
    setMapping(mapping: ColumnMapping[]) {
      const state = queryClient.getQueryData<ImportState>(key);
      const draft = state?.draft;
      if (
        !available ||
        scope.session.error ||
        scope.session.isRefreshing ||
        state?.pending ||
        draft?.recovery === "confirm" ||
        !draft?.file
      )
        return;
      update({
        ...draft,
        mapping: mapping.map((column) => ({ ...column })),
        preview: null,
        recovery: null,
        dirty: true,
      });
    },
    validate() {
      return run("validate", async (draft, start) => {
        const file = requireDraft(draft);
        const mapping = checkedMapping({ ...draft, file });
        const result = await scope.command((token, id, session) => {
          requireImportable(session.status);
          start({ ...draft, mapping, preview: null, dirty: true });
          return csvApi.validate(token, id, file.previewId, mapping);
        });
        return {
          result,
          draft: {
            ...draft,
            file: { ...file, previewId: result.previewId },
            preview: result,
            recovery: null,
            dirty: false,
          },
        };
      });
    },
    confirm() {
      return run("confirm", async (draft, start) => {
        const previewId = draft.preview?.validTasks
          ? draft.preview.previewId
          : undefined;
        if (!previewId)
          throw new ApiError(
            "client",
            "NO_VALID_TASKS",
            "Нужен актуальный предпросмотр с корректными задачами.",
          );
        const result = await scope.command((token, id, session) => {
          requireImportable(session.status);
          start();
          return csvApi.confirm(token, id, previewId);
        });
        return { result, draft: empty };
      });
    },
    cancel() {
      return run("cancel", async (draft, start) => {
        const file = requireDraft(draft);
        await scope.command((token, id, session) => {
          requireImportable(session.status);
          start();
          return csvApi.cancel(token, id, file.previewId);
        });
        return { result: undefined, draft: empty };
      });
    },
  };
}
