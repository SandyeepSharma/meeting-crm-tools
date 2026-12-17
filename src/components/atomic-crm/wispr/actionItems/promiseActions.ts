// Write actions on promises (tasks), shared by Home and Action items. Reads come from the
// promise_ledger view, so every write refreshes both resources.
import { useQueryClient } from "@tanstack/react-query";
import type { Identifier } from "ra-core";
import { useDataProvider, useNotify } from "ra-core";
import { useCallback, useState } from "react";

import type { Task } from "../../types";
import { callAi } from "../ai/aiClient";
import type { Draft } from "../types";
import { shortDate } from "../shared/dates";

export const usePromiseActions = () => {
  const dataProvider = useDataProvider();
  const queryClient = useQueryClient();
  const notify = useNotify();
  const [busy, setBusy] = useState<Record<string, string>>({});

  const refresh = useCallback(() => {
    for (const resource of ["tasks", "promise_ledger", "drafts", "contacts"]) {
      queryClient.invalidateQueries({ queryKey: [resource] });
    }
  }, [queryClient]);

  const withBusy = useCallback(
    async <T>(id: Identifier, label: string, fn: () => Promise<T>) => {
      setBusy((b) => ({ ...b, [String(id)]: label }));
      try {
        return await fn();
      } finally {
        setBusy((b) => {
          const next = { ...b };
          delete next[String(id)];
          return next;
        });
      }
    },
    [],
  );

  const update = useCallback(
    async (task: Pick<Task, "id">, data: Partial<Task>) => {
      await dataProvider.update("tasks", {
        id: task.id,
        data,
        previousData: task,
      });
      refresh();
    },
    [dataProvider, refresh],
  );

  const markDone = useCallback(
    (task: Pick<Task, "id">) =>
      withBusy(task.id, "done", async () => {
        try {
          await update(task, { status: "done" });
          notify("Marked done", { type: "success" });
        } catch (e) {
          notify((e as Error).message, { type: "error" });
        }
      }),
    [notify, update, withBusy],
  );

  const reopen = useCallback(
    (task: Pick<Task, "id">) =>
      withBusy(task.id, "reopen", async () => {
        try {
          await update(task, { status: "open", snoozed_until: null });
        } catch (e) {
          notify((e as Error).message, { type: "error" });
        }
      }),
    [notify, update, withBusy],
  );

  const snooze = useCallback(
    (task: Pick<Task, "id">, until: string) =>
      withBusy(task.id, "snooze", async () => {
        try {
          await update(task, { status: "snoozed", snoozed_until: until });
          notify(`Snoozed until ${shortDate(until)}`, { type: "info" });
        } catch (e) {
          notify((e as Error).message, { type: "error" });
        }
      }),
    [notify, update, withBusy],
  );

  /** Sybill pattern: AI drafts the deliverable, the item waits in "Ready for review". */
  const startWithAi = useCallback(
    (task: Pick<Task, "id" | "draft_id">) =>
      withBusy(task.id, "ai", async () => {
        try {
          const result = await callAi({ action: "start_with_ai", task_id: task.id });
          const draftId = result?.draft?.id ?? task.draft_id ?? null;
          await update(task, { status: "ready_for_review", draft_id: draftId });
          notify("Draft ready for review", { type: "success" });
          return result?.draft ?? null;
        } catch (e) {
          notify(`Could not start with AI: ${(e as Error).message}`, { type: "error" });
          return null;
        }
      }),
    [notify, update, withBusy],
  );

  const nudge = useCallback(
    async (task: Pick<Task, "id">): Promise<Draft> => {
      const result = await callAi({ action: "nudge", task_id: task.id });
      if (!result?.draft) throw new Error("The AI did not return a draft.");
      return result.draft;
    },
    [],
  );

  const markNudged = useCallback(
    (task: Pick<Task, "id">) =>
      update(task, { last_nudged_at: new Date().toISOString() }).catch(() => {}),
    [update],
  );

  const reassign = useCallback(
    (task: Pick<Task, "id">, salesId: Identifier, name: string) =>
      withBusy(task.id, "reassign", async () => {
        try {
          await update(task, { owner_sales_id: salesId, direction: "team" });
          notify(`Assigned to ${name}`, { type: "success" });
        } catch (e) {
          notify((e as Error).message, { type: "error" });
        }
      }),
    [notify, update, withBusy],
  );

  /** Approve a draft: save edits, send it through Gmail, close the promise. */
  const sendDraft = useCallback(
    async (
      draft: Draft,
      edits: { subject: string | null; body_md: string | null },
      task?: Pick<Task, "id"> | null,
    ) => {
      try {
        if (edits.subject !== draft.subject || edits.body_md !== draft.body_md) {
          await dataProvider.update("drafts", {
            id: draft.id,
            data: edits,
            previousData: draft,
          });
        }
        await callAi({ action: "send_email", draft_id: draft.id });
        if (task) await update(task, { status: "done" });
        else refresh();
        notify("Sent", { type: "success" });
        return true;
      } catch (e) {
        notify(`Could not send: ${(e as Error).message}`, { type: "error" });
        return false;
      }
    },
    [dataProvider, notify, refresh, update],
  );

  return {
    busy,
    markDone,
    reopen,
    snooze,
    startWithAi,
    nudge,
    markNudged,
    reassign,
    sendDraft,
    update,
  };
};
