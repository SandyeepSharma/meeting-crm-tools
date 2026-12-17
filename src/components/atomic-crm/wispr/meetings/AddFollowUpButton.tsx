// "Add follow-up" on a call (T29): people on the call, a future date, a short reason.
import { CalendarPlus } from "lucide-react";
import type { Identifier } from "ra-core";
import { useGetMany } from "ra-core";
import { useState } from "react";

import type { Contact } from "../../types";
import { AddFollowUpDialog } from "../shared/AddFollowUp";
import type { Meeting } from "../types";
import { Btn } from "./parts";
import type { MeetingData } from "./useMeetingData";

export const AddFollowUpButton = ({ meeting, data, size }: { meeting: Meeting; data: MeetingData; size?: "sm" | "md" }) => {
  const [open, setOpen] = useState(false);
  const ids = Array.from(
    new Set(
      data.participants
        .filter((p) => p.role !== "self" && p.role !== "mentioned" && p.contact_id != null)
        .map((p) => p.contact_id as Identifier),
    ),
  );
  const { data: people, refetch } = useGetMany<Contact>("contacts", { ids }, { enabled: ids.length > 0 });
  return (
    <>
      <Btn size={size} onClick={() => setOpen(true)} disabled={ids.length === 0} title={ids.length === 0 ? "No known people on this call" : "Set a reminder to follow up with someone from this call on a date"}>
        <CalendarPlus /> Add follow-up
      </Btn>
      {open && (
        <AddFollowUpDialog
          people={people ?? []}
          meetingId={meeting.id}
          onClose={() => setOpen(false)}
          onDone={() => refetch()}
        />
      )}
    </>
  );
};
