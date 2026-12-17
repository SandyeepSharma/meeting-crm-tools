// "Add a follow-up" (T29): pick people, a future date and a short reason. Used on the meeting page (people from the
// call) and fits any list of people. A sooner follow-up that is still ahead is only replaced after a confirm.
import { CalendarPlus } from "lucide-react";
import type { Identifier } from "ra-core";
import { useDataProvider, useNotify } from "ra-core";
import { useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

import type { Contact } from "../../types";
import { Btn } from "../meetings/parts";
import { shortDate, todayIso } from "./dates";
import { followUpDecision, setFollowUp } from "./followUp";

const nameOf = (c: Contact) => `${c.first_name ?? ""} ${c.last_name ?? ""}`.trim();

export const AddFollowUpDialog = ({
  people,
  meetingId,
  onClose,
  onDone,
}: {
  people: Contact[];
  meetingId?: Identifier | null;
  onClose: () => void;
  onDone?: () => void;
}) => {
  const dataProvider = useDataProvider();
  const notify = useNotify();
  const tomorrow = todayIso(1);
  const [picked, setPicked] = useState<Identifier[]>(people.length === 1 ? [people[0].id] : []);
  const [date, setDate] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const ready = picked.length > 0 && date >= tomorrow;

  const toggle = (id: Identifier) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));

  const save = async () => {
    const chosen = people.filter((c) => picked.includes(c.id));
    const clash = chosen.filter((c) => followUpDecision(c.next_follow_up, date, todayIso()) === "confirm");
    if (
      clash.length > 0 &&
      !window.confirm(
        `${clash.map((c) => `${nameOf(c)} already has a follow-up on ${shortDate(c.next_follow_up)}`).join(", ")}. Replace ${clash.length === 1 ? "it" : "them"} with ${shortDate(date)}?`,
      )
    )
      return;
    setBusy(true);
    try {
      await Promise.all(
        chosen.map((c) =>
          dataProvider.update("contacts", {
            id: c.id,
            data: setFollowUp(date, note, meetingId),
            previousData: c,
          }),
        ),
      );
    } catch (e) {
      setBusy(false);
      notify(`Could not save the follow-up: ${(e as Error).message}`, { type: "error" });
      return;
    }
    notify(`Follow-up set for ${chosen.map((c) => c.first_name).join(", ")} on ${shortDate(date)}`, { type: "info" });
    onDone?.();
    onClose();
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-[480px]">
        <DialogHeader>
          <DialogTitle>Add a follow-up</DialogTitle>
        </DialogHeader>
        <div className="flex flex-col gap-3 text-[13px]">
          <fieldset className="flex flex-col gap-1.5">
            <legend className="mb-1 text-[12px] font-semibold text-ink-3">Who</legend>
            {people.length === 0 && <div className="text-ink-3">No people on this call yet.</div>}
            {people.map((c) => (
              <label key={c.id} className="flex min-h-8 items-center gap-2 text-ink max-md:min-h-11">
                <input
                  type="checkbox"
                  checked={picked.includes(c.id)}
                  onChange={() => toggle(c.id)}
                  className="size-3.5 accent-[var(--ink)]"
                />
                <span className="truncate">{nameOf(c)}</span>
                {c.next_follow_up && (
                  <span className="num ml-auto text-[11.5px] text-ink-3">now {shortDate(c.next_follow_up)}</span>
                )}
              </label>
            ))}
          </fieldset>
          <label className="flex flex-col gap-1 text-[12px] font-semibold text-ink-3">
            Date
            <input
              type="date"
              min={tomorrow}
              value={date}
              onChange={(e) => setDate(e.target.value)}
              aria-label="Follow-up date"
              className="num h-9 w-[160px] rounded-[8px] border border-border bg-surface px-2 text-[13px] font-normal text-ink outline-none max-md:h-11 max-md:text-[16px]"
            />
          </label>
          <label className="flex flex-col gap-1 text-[12px] font-semibold text-ink-3">
            Why
            <input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Short note, e.g. he will share his content"
              aria-label="Follow-up reason"
              className="h-9 rounded-[8px] border border-border bg-surface px-2.5 text-[13px] font-normal text-ink outline-none max-md:h-11 max-md:text-[16px]"
            />
          </label>
        </div>
        <DialogFooter>
          <Btn variant="quiet" onClick={onClose}>
            Cancel
          </Btn>
          <Btn variant="primary" onClick={save} disabled={!ready || busy}>
            <CalendarPlus /> Save follow-up
          </Btn>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
