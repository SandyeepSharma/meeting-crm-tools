// Header control "Who was on this call?" (T23): tick the real people, merge every other voice into one.
import { Check, Users } from "lucide-react";
import { useDataProvider, useGetList, useNotify } from "ra-core";
import { useMemo, useState } from "react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

import { callAi } from "../ai/aiClient";
import { useRemember } from "../memory";
import type { Contact } from "../../types";
import type { Meeting } from "../types";
import { applyAttendees, defaultTarget, isAttendeeLabel, sampleFor, speakerLabels, type Attendee } from "./attendeeMerge";
import { Btn, NativeSelect } from "./parts";
import type { MeetingData } from "./useMeetingData";

export const WhoWasThere = ({ meeting, data, refetch }: { meeting: Meeting; data: MeetingData; refetch: () => void }) => {
  const dataProvider = useDataProvider();
  const notify = useNotify();
  const remember = useRemember();
  const people = data.participants.filter((p) => p.role !== "mentioned");
  const { data: contacts = [] } = useGetList<Contact>("contacts", {
    pagination: { page: 1, perPage: 300 },
    sort: { field: "first_name", order: "ASC" },
  });
  const initial = useMemo<Attendee[]>(
    () =>
      people
        .filter((p) => p.role === "self" || p.contact_id != null)
        .map((p) => ({
          name: p.display_name,
          contact_id: p.contact_id,
          label: p.speaker_label ?? p.display_name,
          participant: p,
          isSelf: p.role === "self",
        })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [data.participants],
  );
  const [open, setOpen] = useState(false);
  const [attendees, setAttendees] = useState<Attendee[]>(initial);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [newName, setNewName] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  const ctx = { dataProvider, meeting, participants: data.participants, remember };
  const stray = speakerLabels(ctx).filter((l) => !isAttendeeLabel(attendees, l));
  const target = (l: string) => mapping[l] ?? defaultTarget(attendees);
  // more voices than people on the call, and nobody has fixed the list by hand yet (T24)
  const needsCheck = stray.length > 0 && !(meeting.edited_fields ?? []).includes("participants");
  const missing = stray.some((l) => !target(l));

  const toggle = (p: (typeof people)[number]) =>
    setAttendees((cur) =>
      cur.some((a) => a.participant?.id === p.id)
        ? cur.filter((a) => a.participant?.id !== p.id)
        : [...cur, { name: p.display_name, contact_id: p.contact_id, label: p.speaker_label ?? p.display_name, participant: p, isSelf: p.role === "self" }],
    );

  const addPerson = (name: string, contactId: Contact["id"] | null) => {
    const n = name.trim();
    if (!n || attendees.some((a) => a.name.toLowerCase() === n.toLowerCase())) return;
    setAttendees((cur) => [...cur, { name: n, contact_id: contactId, label: n }]);
    setNewName("");
  };

  const apply = async () => {
    setBusy(true);
    try {
      const full: Record<string, string> = {};
      for (const l of stray) full[l] = target(l);
      await applyAttendees(ctx, attendees, full);
      setDone(true);
      refetch();
    } catch (e) {
      notify(`Could not apply: ${(e as Error).message}`, { type: "error" });
    } finally {
      setBusy(false);
    }
  };

  const reanalyse = async () => {
    try {
      await callAi({ action: "process_meeting", meeting_id: meeting.id, force: true });
      notify("Re-analysis started", { type: "info" });
      setOpen(false);
      refetch();
    } catch (e) {
      notify((e as Error).message, { type: "error" });
    }
  };

  const match = newName.trim()
    ? contacts.filter((c) => `${c.first_name} ${c.last_name}`.toLowerCase().includes(newName.trim().toLowerCase())).slice(0, 4)
    : [];

  return (
    <Popover
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) {
          setAttendees(initial);
          setMapping({});
          setDone(false);
        }
      }}
    >
      <PopoverTrigger
        render={
          <button
            type="button"
            title={needsCheck ? "Some voices on the recording are not matched to a person yet. Click to match them." : "See who was on the call and match voices to people"}
            className={`inline-flex h-6 items-center gap-1 rounded-full px-2 text-[11.5px] font-medium hover:bg-hover hover:text-ink max-md:h-9 ${needsCheck ? "bg-warn-soft text-warn" : "text-ink-3"}`}
          />
        }
      >
        <Users className="size-3" /> {needsCheck ? "Check who was on this call" : "Who was on this call?"}
      </PopoverTrigger>
      <PopoverContent align="start" className="max-h-[80dvh] w-[24rem] gap-2 overflow-y-auto bg-surface p-3">
        {done ? (
          <div className="flex flex-col gap-2">
            <p className="text-[13px] text-ink">Saved. The extra voices are merged and the mapping is remembered.</p>
            <Btn variant="primary" onClick={reanalyse}>
              Re-analyse with these people
            </Btn>
            <Btn variant="quiet" onClick={() => setOpen(false)}>
              Not now
            </Btn>
          </div>
        ) : (
          <>
            <div className="eyebrow">Who was really on this call?</div>
            <ul className="flex flex-col gap-1">
              {people.map((p) => {
                const on = attendees.some((a) => a.participant?.id === p.id);
                return (
                  <li key={p.id}>
                    <button
                      type="button"
                      aria-pressed={on}
                      disabled={p.role === "self"}
                      onClick={() => toggle(p)}
                      className="flex h-8 w-full items-center gap-2 rounded-[8px] px-2 text-left text-[12.5px] text-ink hover:bg-hover max-md:h-11"
                    >
                      <span className={`grid size-4 place-items-center rounded-[4px] border ${on ? "border-ink bg-ink text-page" : "border-border"}`}>{on && <Check className="size-3" />}</span>
                      <span className="truncate">{p.role === "self" ? `${p.display_name} (you)` : p.display_name}</span>
                    </button>
                  </li>
                );
              })}
              {attendees
                .filter((a) => !a.participant)
                .map((a) => (
                  <li key={a.name} className="flex h-8 items-center gap-2 px-2 text-[12.5px] text-ink">
                    <span className="grid size-4 place-items-center rounded-[4px] border border-ink bg-ink text-page"><Check className="size-3" /></span>
                    {a.name} <span className="text-[11px] text-ink-3">new</span>
                  </li>
                ))}
            </ul>
            <div className="flex gap-2">
              <input
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && addPerson(newName, null)}
                placeholder="Add someone: name or contact"
                className="h-8 min-w-0 flex-1 rounded-[8px] border border-border bg-surface px-2 text-[12.5px] text-ink outline-none max-md:h-11 max-md:text-[16px]"
              />
              <Btn size="sm" onClick={() => addPerson(newName, null)} disabled={!newName.trim()}>
                Add
              </Btn>
            </div>
            {match.map((c) => (
              <button key={c.id} type="button" onClick={() => addPerson(`${c.first_name} ${c.last_name}`.trim(), c.id)} className="h-8 rounded-[8px] px-2 text-left text-[12.5px] text-ink-2 hover:bg-hover">
                {c.first_name} {c.last_name}
                {c.title ? <span className="text-ink-3">, {c.title}</span> : null}
              </button>
            ))}
            {stray.length > 0 && (
              <>
                <div className="eyebrow mt-1">Other voices to merge</div>
                <ul className="flex flex-col gap-2">
                  {stray.map((l) => (
                    <li key={l} className="flex flex-col gap-1 rounded-[8px] border border-hairline p-2">
                      <div className="flex items-center justify-between gap-2 text-[12.5px] text-ink">
                        <span className="truncate font-medium">{l}</span>
                        <NativeSelect value={target(l)} onChange={(e) => setMapping((m) => ({ ...m, [l]: e.target.value }))} aria-label={`Who is ${l}`}>
                          <option value="">Pick a person</option>
                          {attendees.map((a) => (
                            <option key={a.label} value={a.label}>
                              {a.name}
                            </option>
                          ))}
                        </NativeSelect>
                      </div>
                      {sampleFor(ctx, l) && <p className="text-[11.5px] leading-snug text-ink-3">{sampleFor(ctx, l)}</p>}
                    </li>
                  ))}
                </ul>
              </>
            )}
            <Btn variant="primary" onClick={apply} disabled={busy || missing || attendees.length === 0}>
              {busy ? "Applying" : stray.length ? "Merge and save" : "Save"}
            </Btn>
          </>
        )}
      </PopoverContent>
    </Popover>
  );
};
