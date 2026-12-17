// A person on the meeting header (T20): the name opens their contact page (the contact is created first when
// the call has no contact for them yet), and a small popover edits their details right here.
import { Pencil } from "lucide-react";
import {
  useDataProvider,
  useGetIdentity,
  useGetList,
  useGetOne,
  useNotify,
  useUpdate,
  type Identifier,
} from "ra-core";
import { useState } from "react";
import { useNavigate } from "react-router";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

import type { Company, Contact } from "../../types";
import { useConfigurationContext } from "../../root/ConfigurationContext";
import { Avatarish } from "../shared/ui";
import type { MeetingParticipant } from "../types";
import { Btn, NativeSelect } from "./parts";

const norm = (s: string | null | undefined) =>
  (s ?? "").toLowerCase().replace(/[^\p{L}\p{N} ]/gu, " ").replace(/\s+/g, " ").trim();

const splitName = (name: string) => {
  const parts = name.trim().split(/\s+/);
  return { first_name: parts[0] ?? "", last_name: parts.slice(1).join(" ") };
};

/** The contact for a participant row: its contact_id, else an exact name match, else create one. */
const useEnsureContact = (p: MeetingParticipant, meetingStartedAt?: string | null) => {
  const dataProvider = useDataProvider();
  const { identity } = useGetIdentity();
  const [update] = useUpdate();
  return async (): Promise<Identifier> => {
    if (p.contact_id != null) return p.contact_id;
    const { data } = await dataProvider.getList<Contact>("contacts", {
      pagination: { page: 1, perPage: 500 },
      sort: { field: "id", order: "ASC" },
      filter: {},
    });
    const hit = data.find((c) => norm(`${c.first_name} ${c.last_name}`) === norm(p.display_name));
    let id: Identifier;
    if (hit) id = hit.id;
    else {
      const now = meetingStartedAt ?? new Date().toISOString();
      const created = await dataProvider.create<Contact>("contacts", {
        data: {
          ...splitName(p.display_name),
          title: "",
          status: "cold",
          source: "met",
          email_jsonb: p.email ? [{ email: p.email, type: "Work" }] : [],
          phone_jsonb: [],
          tags: [],
          has_newsletter: false,
          first_seen: now,
          last_seen: now,
          sales_id: identity?.id,
        },
      });
      id = created.data.id;
    }
    await update("meeting_participants", { id: p.id, data: { contact_id: id }, previousData: p }, { returnPromise: true });
    return id;
  };
};

export const PersonLink = ({
  p,
  startedAt,
  onChanged,
}: {
  p: MeetingParticipant;
  startedAt?: string | null;
  onChanged: () => void;
}) => {
  const navigate = useNavigate();
  const notify = useNotify();
  const ensure = useEnsureContact(p, startedAt);
  const [busy, setBusy] = useState(false);

  const open = async () => {
    setBusy(true);
    try {
      const id = await ensure();
      onChanged();
      navigate(`/contacts/${id}/show`);
    } catch (e) {
      notify(`Could not open the contact: ${(e as Error).message}`, { type: "error" });
    } finally {
      setBusy(false);
    }
  };

  const isSelf = p.role === "self";
  return (
    <span className="inline-flex items-center gap-1.5">
      <Avatarish name={p.display_name} size={22} />
      {isSelf ? (
        <span>You</span>
      ) : (
        <button
          type="button"
          onClick={open}
          disabled={busy}
          className="rounded-[4px] text-[12.5px] text-ink-2 underline decoration-hairline decoration-1 underline-offset-[3px] hover:text-ink hover:decoration-ink-3 disabled:opacity-60 max-md:min-h-11"
          title="Open contact"
        >
          {p.display_name}
        </button>
      )}
      {!isSelf && <EditDetails p={p} ensure={ensure} onChanged={onChanged} />}
    </span>
  );
};

const input =
  "h-8 w-full rounded-[8px] border border-border bg-surface px-2 text-[12.5px] text-ink outline-none focus-visible:ring-2 focus-visible:ring-accent-ink/30 max-md:h-11 max-md:text-[16px]";

const EditDetails = ({
  p,
  ensure,
  onChanged,
}: {
  p: MeetingParticipant;
  ensure: () => Promise<Identifier>;
  onChanged: () => void;
}) => {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <button
            type="button"
            aria-label={`Edit details for ${p.display_name}`}
            title="Edit details"
            className="inline-flex size-5 items-center justify-center rounded-[6px] text-ink-3 hover:bg-hover hover:text-ink max-md:size-8"
          />
        }
      >
        <Pencil className="size-3" />
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[300px] max-w-[calc(100vw-24px)] p-3">
        {open && <DetailsForm p={p} ensure={ensure} onSaved={() => { setOpen(false); onChanged(); }} />}
      </PopoverContent>
    </Popover>
  );
};

const DetailsForm = ({
  p,
  ensure,
  onSaved,
}: {
  p: MeetingParticipant;
  ensure: () => Promise<Identifier>;
  onSaved: () => void;
}) => {
  const notify = useNotify();
  const dataProvider = useDataProvider();
  const { wispr } = useConfigurationContext();
  const { data: contact } = useGetOne<Contact>("contacts", { id: p.contact_id! }, { enabled: p.contact_id != null });
  const { data: companies = [] } = useGetList<Company>("companies", {
    pagination: { page: 1, perPage: 200 },
    sort: { field: "name", order: "ASC" },
  });
  const [edit, setEdit] = useState<Partial<{ phone: string; email: string; company_id: string; relationship_type: string; relation_note: string }>>({});
  const [saving, setSaving] = useState(false);

  const value = {
    phone: edit.phone ?? contact?.phone_jsonb?.[0]?.number ?? "",
    email: edit.email ?? contact?.email_jsonb?.[0]?.email ?? p.email ?? "",
    company_id: edit.company_id ?? String(contact?.company_id ?? ""),
    relationship_type: edit.relationship_type ?? contact?.relationship_type ?? "",
    relation_note: edit.relation_note ?? contact?.relation_note ?? "",
  };
  const set = (k: keyof typeof value) => (e: { target: { value: string } }) => setEdit((s) => ({ ...s, [k]: e.target.value }));

  const save = async () => {
    setSaving(true);
    try {
      const id = await ensure();
      const current = contact ?? (await dataProvider.getOne<Contact>("contacts", { id })).data;
      const phones = [...(current.phone_jsonb ?? [])];
      if (value.phone.trim()) {
        if (phones.length) phones[0] = { ...phones[0], number: value.phone.trim() };
        else phones.push({ number: value.phone.trim(), type: "Work" });
      } else phones.splice(0, 1);
      const emails = [...(current.email_jsonb ?? [])];
      if (value.email.trim()) {
        if (emails.length) emails[0] = { ...emails[0], email: value.email.trim() };
        else emails.push({ email: value.email.trim(), type: "Work" });
      } else emails.splice(0, 1);
      await dataProvider.update("contacts", {
        id,
        data: {
          phone_jsonb: phones,
          email_jsonb: emails,
          company_id: value.company_id ? Number(value.company_id) : null,
          relationship_type: value.relationship_type || null,
          relation_note: value.relation_note || null,
        },
        previousData: current,
      });
      notify("Details saved", { type: "info" });
      onSaved();
    } catch (e) {
      notify(`Could not save: ${(e as Error).message}`, { type: "error" });
    } finally {
      setSaving(false);
    }
  };

  const label = "flex flex-col gap-1 text-[11.5px] text-ink-3";
  return (
    <div className="flex flex-col gap-2.5">
      <div className="text-[13px] font-medium text-ink">{p.display_name}</div>
      <label className={label}>
        Phone
        <input className={input} inputMode="tel" value={value.phone} onChange={set("phone")} />
      </label>
      <label className={label}>
        Email
        <input className={input} type="email" value={value.email} onChange={set("email")} />
      </label>
      <label className={label}>
        Company
        <NativeSelect className="w-full" value={value.company_id} onChange={set("company_id")}>
          <option value="">No company</option>
          {companies.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </NativeSelect>
      </label>
      <label className={label}>
        Relationship
        <NativeSelect className="w-full" value={value.relationship_type} onChange={set("relationship_type")}>
          <option value="">Not set</option>
          {wispr.relationshipTypes.map((t) => (
            <option key={t.value} value={t.value}>
              {t.label}
            </option>
          ))}
        </NativeSelect>
      </label>
      <label className={label}>
        Notes
        <textarea
          className={`${input} h-16 resize-none py-1.5`}
          value={value.relation_note}
          onChange={set("relation_note")}
          placeholder="How you know each other"
        />
      </label>
      <Btn variant="primary" onClick={save} disabled={saving}>
        {saving ? "Saving" : "Save"}
      </Btn>
    </div>
  );
};
