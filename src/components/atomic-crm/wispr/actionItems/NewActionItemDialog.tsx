// "+ New action item" with natural language due dates ("next Friday") via chrono-node (PRD 7.3).
import { useDataProvider, useGetList, useNotify } from "ra-core";
import { useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { CalendarDays, Loader2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

import type { Contact, TaskDirection } from "../../types";
import { parseDue } from "./parseDue";

const field =
  "h-11 w-full rounded-lg border border-border bg-surface px-3 text-[16px] text-ink outline-none focus:border-accent-ink md:h-9 md:text-[13.5px]";

export const NewActionItemDialog = ({
  open,
  onOpenChange,
  defaultDirection = "i_owe",
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  defaultDirection?: TaskDirection;
}) => {
  const dataProvider = useDataProvider();
  const queryClient = useQueryClient();
  const notify = useNotify();
  const { data: contacts } = useGetList<Contact>("contacts", {
    pagination: { page: 1, perPage: 500 },
    sort: { field: "first_name", order: "ASC" },
  });
  const [text, setText] = useState("");
  const [direction, setDirection] = useState<TaskDirection>(defaultDirection);
  const [contactId, setContactId] = useState("");
  const [duePhrase, setDuePhrase] = useState("");
  const [priority, setPriority] = useState("2");
  const [saving, setSaving] = useState(false);

  const due = useMemo(() => parseDue(duePhrase), [duePhrase]);

  const reset = () => {
    setText("");
    setContactId("");
    setDuePhrase("");
    setPriority("2");
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    setSaving(true);
    const contact = contacts?.find((c) => String(c.id) === contactId);
    try {
      await dataProvider.create("tasks", {
        data: {
          text: text.trim(),
          type: "follow-up",
          direction,
          contact_id: contact?.id ?? null,
          company_id: contact?.company_id ?? null,
          owner_contact_id: direction === "they_owe" ? (contact?.id ?? null) : null,
          due_date: due ? due.toISOString() : null,
          due_source: due ? "explicit" : "none",
          priority: Number(priority),
          status: "open",
          created_by: "user",
        },
      });
      for (const r of ["tasks", "promise_ledger"]) queryClient.invalidateQueries({ queryKey: [r] });
      notify("Action item added", { type: "success" });
      reset();
      onOpenChange(false);
    } catch (err) {
      notify((err as Error).message, { type: "error" });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="gap-4 sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>New action item</DialogTitle>
        </DialogHeader>
        <form onSubmit={save} className="flex flex-col gap-3">
          <label className="flex flex-col gap-1 text-[12px] font-medium text-ink-3">
            What will happen
            <textarea
              autoFocus
              required
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="You will send the proposal with storage costs"
              className={`${field} h-auto min-h-20 py-2 leading-snug`}
            />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="flex flex-col gap-1 text-[12px] font-medium text-ink-3">
              Who owes it
              <select value={direction} onChange={(e) => setDirection(e.target.value as TaskDirection)} className={field}>
                <option value="i_owe">I owe</option>
                <option value="they_owe">They owe</option>
                <option value="team">Team</option>
              </select>
            </label>
            <label className="flex flex-col gap-1 text-[12px] font-medium text-ink-3">
              Person
              <select value={contactId} onChange={(e) => setContactId(e.target.value)} className={field}>
                <option value="">Nobody</option>
                {(contacts ?? []).map((c) => (
                  <option key={c.id} value={String(c.id)}>
                    {`${c.first_name ?? ""} ${c.last_name ?? ""}`.trim()}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-[12px] font-medium text-ink-3">
              Due
              <input
                value={duePhrase}
                onChange={(e) => setDuePhrase(e.target.value)}
                placeholder="next Friday"
                className={field}
              />
            </label>
            <label className="flex flex-col gap-1 text-[12px] font-medium text-ink-3">
              Priority
              <select value={priority} onChange={(e) => setPriority(e.target.value)} className={field}>
                <option value="1">P1</option>
                <option value="2">P2</option>
                <option value="3">P3</option>
              </select>
            </label>
          </div>
          <p className="flex min-h-5 items-center gap-1.5 text-[12.5px] text-ink-3" aria-live="polite">
            {duePhrase.trim() ? (
              due ? (
                <>
                  <CalendarDays className="size-3.5" />
                  Due {due.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })}
                </>
              ) : (
                "Could not read that date. Try \"next Friday\" or \"Dec 13\"."
              )
            ) : (
              "No due date."
            )}
          </p>
          <DialogFooter>
            <button
              type="submit"
              disabled={saving || !text.trim()}
              className="inline-flex h-11 items-center justify-center gap-1.5 rounded-lg bg-ink px-3.5 text-[13px] font-medium text-page hover:opacity-90 disabled:opacity-40 md:h-9"
            >
              {saving && <Loader2 className="size-3.5 animate-spin" />}
              Add action item
            </button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};
