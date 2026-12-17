// Manual edits on the meeting header (T10, PRD 6.1: manual edits always win over AI).
// Every edit appends the field name to meetings.edited_fields so re-processing leaves it alone.
import { Check, Pencil, Plus, Search, Trash2, UserCog, X } from "lucide-react";
import {
  useCreate,
  useDelete,
  useGetIdentity,
  useGetList,
  useNotify,
  useUpdate,
} from "ra-core";
import { useState, type ReactNode } from "react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

import { useConfigurationContext } from "../../root/ConfigurationContext";
import type { Company, Contact, Deal } from "../../types";
import type { Meeting, MeetingParticipant } from "../types";
import { LANGUAGE_LABELS, resolveTalk, typeLabel } from "./meetingUtils";
import { NativeSelect } from "./parts";
import { memKey, useRemember } from "../memory";
import type { MeetingData } from "./useMeetingData";

type Save = (p: Partial<Meeting>, marks?: string[]) => Promise<void>;

/** Update the meeting and remember which fields were changed by hand. */
export const useMeetingEdit = (meeting: Meeting, refetch: () => void) => {
  const [update] = useUpdate();
  const notify = useNotify();
  const remember = useRemember();
  return async (patch: Partial<Meeting>, marks: string[] = []) => {
    const edited = Array.from(
      new Set([...(meeting.edited_fields ?? []), ...Object.keys(patch), ...marks]),
    );
    try {
      await update(
        "meetings",
        { id: meeting.id, data: { ...patch, edited_fields: edited }, previousData: meeting },
        { returnPromise: true },
      );
      refetch();
      // learn from it (T12): the same title should not need the same correction twice
      if (patch.title && patch.title !== meeting.title)
        await remember("title_rule", meeting.title, { title: patch.title }, meeting.id);
      if (patch.meeting_type)
        await remember("type_rule", patch.title ?? meeting.title, { meeting_type: patch.meeting_type }, meeting.id);
    } catch (e) {
      notify(`Could not save: ${(e as Error).message}`, { type: "error" });
    }
  };
};

export const EditedHint = ({ meeting, field }: { meeting: Meeting; field: string }) =>
  meeting.edited_fields?.includes(field) ? (
    <span
      className="text-[10.5px] font-medium uppercase tracking-wide text-ink-3"
      title="You edited this by hand. Re-processing will not change it."
    >
      edited
    </span>
  ) : null;

export const EditableTitle = ({
  meeting,
  save,
}: {
  meeting: Meeting;
  save: Save;
}) => {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(meeting.title);
  const commit = async () => {
    setEditing(false);
    const next = value.trim();
    if (next && next !== meeting.title) await save({ title: next });
    else setValue(meeting.title);
  };
  if (editing)
    return (
      <input
        autoFocus
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") commit();
          if (e.key === "Escape") {
            setValue(meeting.title);
            setEditing(false);
          }
        }}
        aria-label="Meeting title"
        className="page-title min-w-[260px] max-w-full rounded-[8px] border border-border bg-surface px-2 text-ink outline-none focus-visible:ring-2 focus-visible:ring-accent-ink/30"
      />
    );
  return (
    <h1 className="page-title text-ink">
      <button
        type="button"
        onClick={() => {
          setValue(meeting.title);
          setEditing(true);
        }}
        title="Click to rename"
        className="group -mx-1 inline-flex cursor-text items-center gap-2 rounded-[8px] px-1 text-left hover:bg-hover"
      >
        {meeting.title}
        <Pencil className="size-3.5 text-ink-3 opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100" />
      </button>
    </h1>
  );
};

type Option = { id: string | number; label: string; sub?: string };

/** Small search popover: pick one, create from the typed text, or remove the link. */
const Picker = ({
  trigger,
  options,
  placeholder,
  onPick,
  onCreate,
  onRemove,
  createLabel,
  title,
}: {
  trigger: ReactNode;
  options: Option[];
  placeholder: string;
  onPick: (o: Option) => void | Promise<void>;
  onCreate?: (text: string) => void | Promise<void>;
  onRemove?: () => void | Promise<void>;
  createLabel?: string;
  title: string;
}) => {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const text = q.trim().toLowerCase();
  const shown = options.filter((o) => !text || o.label.toLowerCase().includes(text)).slice(0, 8);
  const done = () => {
    setOpen(false);
    setQ("");
  };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <button
            type="button"
            title={title}
            className="inline-flex cursor-pointer items-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-accent-ink/30"
          />
        }
      >
        {trigger}
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72 gap-2 bg-surface p-2">
        <label className="flex h-9 items-center gap-2 rounded-[8px] border border-border bg-surface px-2.5">
          <Search className="size-3.5 text-ink-3" />
          <input
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={placeholder}
            className="flex-1 bg-transparent text-[13px] text-ink outline-none placeholder:text-ink-3"
          />
        </label>
        <ul className="flex max-h-56 flex-col overflow-y-auto">
          {shown.map((o) => (
            <li key={o.id}>
              <button
                type="button"
                onClick={async () => {
                  await onPick(o);
                  done();
                }}
                className="flex w-full flex-col rounded-[6px] px-2 py-1.5 text-left text-[13px] text-ink hover:bg-hover"
              >
                {o.label}
                {o.sub && <span className="text-[11.5px] text-ink-3">{o.sub}</span>}
              </button>
            </li>
          ))}
          {shown.length === 0 && <li className="px-2 py-1.5 text-[12.5px] text-ink-3">No match</li>}
        </ul>
        {onCreate && text && (
          <button
            type="button"
            onClick={async () => {
              await onCreate(q.trim());
              done();
            }}
            className="flex items-center gap-1.5 rounded-[6px] px-2 py-1.5 text-left text-[13px] text-accent-ink hover:bg-hover"
          >
            <Plus className="size-3.5" /> {createLabel ?? "Create"} "{q.trim()}"
          </button>
        )}
        {onRemove && (
          <button
            type="button"
            onClick={async () => {
              await onRemove();
              done();
            }}
            className="flex items-center gap-1.5 rounded-[6px] px-2 py-1.5 text-left text-[13px] text-brand-red hover:bg-brand-red-soft"
          >
            <X className="size-3.5" /> Remove link
          </button>
        )}
      </PopoverContent>
    </Popover>
  );
};

const chipBase =
  "inline-flex h-5 items-center gap-1 whitespace-nowrap rounded-full px-2 text-[11px] font-semibold";

export const CompanyPicker = ({
  meeting,
  company,
  deal,
  save,
}: {
  meeting: Meeting;
  company: Company | undefined;
  deal: Deal | undefined;
  save: Save;
}) => {
  const { identity } = useGetIdentity();
  const [create] = useCreate();
  const remember = useRemember();
  const { data = [] } = useGetList<Company>("companies", {
    pagination: { page: 1, perPage: 300 },
    sort: { field: "name", order: "ASC" },
  });
  const set = async (id: Company["id"] | null, name?: string) => {
    const patch: Partial<Meeting> = { company_id: id };
    // a deal of another company no longer fits
    if (deal && deal.company_id !== id) patch.deal_id = null;
    await save(patch);
    if (id != null && name)
      await remember(
        "note",
        `meeting_company:${memKey(meeting.title)}`,
        { text: `The user links meetings titled "${meeting.title}" to the company ${name}.` },
        meeting.id,
      );
  };
  return (
    <>
      <Picker
        title="Change company"
        placeholder="Search companies"
        trigger={
          company ? (
            <span className={cn(chipBase, "border border-border text-ink-2 hover:bg-hover")}>
              {company.name}
            </span>
          ) : (
            <span className={cn(chipBase, "border border-dashed border-border text-ink-3 hover:bg-hover")}>
              <Plus className="size-2.5" /> Company
            </span>
          )
        }
        options={data.map((c) => ({ id: c.id, label: c.name, sub: c.sector ?? undefined }))}
        onPick={(o) => set(o.id, o.label)}
        onCreate={async (name) => {
          const res = await create(
            "companies",
            { data: { name, sales_id: identity?.id } },
            { returnPromise: true },
          );
          await set(res.id, name);
        }}
        createLabel="Create company"
        onRemove={company ? () => set(null) : undefined}
      />
      <EditedHint meeting={meeting} field="company_id" />
    </>
  );
};

export const DealPicker = ({
  meeting,
  deal,
  save,
}: {
  meeting: Meeting;
  deal: Deal | undefined;
  save: Save;
}) => {
  const { identity } = useGetIdentity();
  const { dealStages } = useConfigurationContext();
  const [create] = useCreate();
  const remember = useRemember();
  const saveDeal = async (id: Deal["id"] | null, name?: string) => {
    await save({ deal_id: id });
    if (id != null && name)
      await remember(
        "note",
        `meeting_deal:${memKey(meeting.title)}`,
        { text: `The user links meetings titled "${meeting.title}" to the deal ${name}.` },
        meeting.id,
      );
  };
  const { data = [] } = useGetList<Deal>("deals", {
    pagination: { page: 1, perPage: 300 },
    sort: { field: "name", order: "ASC" },
  });
  const same = data.filter((d) => meeting.company_id != null && d.company_id === meeting.company_id);
  const rest = data.filter((d) => !same.includes(d));
  return (
    <>
      <Picker
        title="Change deal"
        placeholder="Search deals"
        trigger={
          deal ? (
            <span className={cn(chipBase, "border border-border text-ink-2 hover:bg-hover")}>
              {deal.name}
              <span className="font-normal text-ink-3">{String(deal.stage).replace(/-/g, " ")}</span>
            </span>
          ) : (
            <span className={cn(chipBase, "border border-dashed border-border text-ink-3 hover:bg-hover")}>
              <Plus className="size-2.5" /> Deal
            </span>
          )
        }
        options={[...same, ...rest].map((d) => ({
          id: d.id,
          label: d.name,
          sub: same.includes(d) ? "Same company" : undefined,
        }))}
        onPick={(o) => saveDeal(o.id, o.label)}
        onCreate={async (name) => {
          const res = await create(
            "deals",
            {
              data: {
                name,
                company_id: meeting.company_id,
                stage: dealStages[0]?.value ?? "opportunity",
                sales_id: identity?.id,
                contact_ids: [],
              },
            },
            { returnPromise: true },
          );
          await saveDeal(res.id, name);
        }}
        createLabel="Create deal"
        onRemove={deal ? () => save({ deal_id: null }) : undefined}
      />
      <EditedHint meeting={meeting} field="deal_id" />
    </>
  );
};

/** Type and language chips that are selects. */
export const TypeLanguageSelects = ({
  meeting,
  save,
}: {
  meeting: Meeting;
  save: Save;
}) => {
  const { wispr } = useConfigurationContext();
  const types = wispr?.meetingTypes ?? [];
  const typeOptions = types.some((t) => t.value === meeting.meeting_type)
    ? types
    : meeting.meeting_type
      ? [...types, { value: meeting.meeting_type, label: typeLabel(meeting.meeting_type) }]
      : types;
  const langs = Array.from(new Set(["en", "hi", "hi-en", ...(meeting.language ? [meeting.language] : [])]));
  const cls = "h-6 rounded-full border-transparent bg-hover px-2 text-[11px] font-semibold text-ink-2 max-md:h-9";
  return (
    <>
      <NativeSelect
        aria-label="Meeting type"
        className={cls}
        value={meeting.meeting_type ?? ""}
        onChange={(e) => save({ meeting_type: e.target.value || null })}
      >
        <option value="">No type</option>
        {typeOptions.map((t) => (
          <option key={t.value} value={t.value}>
            {t.label}
          </option>
        ))}
      </NativeSelect>
      <EditedHint meeting={meeting} field="meeting_type" />
      <NativeSelect
        aria-label="Language"
        className={cls}
        value={meeting.language ?? ""}
        onChange={(e) => save({ language: e.target.value || null })}
      >
        <option value="">No language</option>
        {langs.map((l) => (
          <option key={l} value={l}>
            {LANGUAGE_LABELS[l] ?? l.toUpperCase()}
          </option>
        ))}
      </NativeSelect>
      <EditedHint meeting={meeting} field="language" />
    </>
  );
};

/** Remove a participant, link a speaker to a contact, "This is me", add a contact. */
export const EditPeople = ({
  meeting,
  data,
  refetch,
  save,
}: {
  meeting: Meeting;
  data: MeetingData;
  refetch: () => void;
  save: Save;
}) => {
  const [update] = useUpdate();
  const [create] = useCreate();
  const [del] = useDelete();
  const notify = useNotify();
  const remember = useRemember();
  const people = data.participants.filter((p) => p.role !== "mentioned");
  const self = people.find((p) => p.role === "self");
  const { data: contacts = [] } = useGetList<Contact>("contacts", {
    pagination: { page: 1, perPage: 300 },
    sort: { field: "first_name", order: "ASC" },
  });
  const contactOptions = contacts.map((c) => ({
    id: c.id,
    label: `${c.first_name} ${c.last_name}`.trim(),
    sub: c.title || undefined,
  }));
  const done = async (msg?: string) => {
    refetch();
    if (msg) notify(msg, { type: "info" });
  };

  /** Persist scorecards.talk merged by person (names from participants). */
  const saveTalk = async (after: MeetingParticipant[], asSelf: string[] = []) => {
    const sc = data.scorecard;
    if (!sc?.talk) return;
    const lc = (x: string) => x.trim().toLowerCase();
    const rows = sc.talk.map((t) =>
      asSelf.some((l) => lc(l) === lc(t.speaker)) ? { ...t, is_self: true } : t,
    );
    const talk = resolveTalk(rows, after).map(({ name, ...t }) => ({
      ...t,
      speaker: t.is_self ? (rows.find((r) => r.is_self)?.speaker ?? "Me") : name,
    }));
    await update("scorecards", { id: sc.id, data: { talk }, previousData: sc }, { returnPromise: true });
  };

  const remove = async (p: MeetingParticipant) => {
    await del("meeting_participants", { id: p.id, previousData: p }, { returnPromise: true });
    await saveTalk(data.participants.filter((x) => x.id !== p.id));
    await save({}, ["participants"]);
    await done();
  };

  const link = async (p: MeetingParticipant, id: string | number, label: string) => {
    await update(
      "meeting_participants",
      { id: p.id, data: { contact_id: id, display_name: label }, previousData: p },
      { returnPromise: true },
    );
    await saveTalk(data.participants.map((x) => (x.id === p.id ? { ...x, display_name: label } : x)));
    await save({}, ["participants"]);
    await remember("speaker_alias", p.speaker_label ?? p.display_name, { contact_id: id, name: label }, meeting.id);
    if (memKey(p.display_name) !== memKey(label))
      await remember("contact_alias", p.display_name, { contact_id: id, name: label }, meeting.id);
    await done(`${p.display_name} linked to ${label}`);
  };

  // "This is me": fold the duplicate into the self row, then drop it.
  const thisIsMe = async (p: MeetingParticipant) => {
    if (!self) return;
    await update(
      "meeting_participants",
      {
        id: self.id,
        data: {
          talk_pct: Math.round(((self.talk_pct ?? 0) + (p.talk_pct ?? 0)) * 10) / 10,
          spoke: true,
        },
        previousData: self,
      },
      { returnPromise: true },
    );
    // transcript lines said by the duplicate now belong to the self speaker
    const selfLabel = self.speaker_label ?? self.display_name;
    const dupLabels = [p.speaker_label, p.display_name].filter(Boolean);
    if (meeting.transcript_segments?.some((s) => dupLabels.includes(s.speaker))) {
      await save({
        transcript_segments: meeting.transcript_segments.map((s) =>
          dupLabels.includes(s.speaker) ? { ...s, speaker: selfLabel } : s,
        ),
      });
    }
    // the scorecard talk rows of the duplicate become the self row, then merge
    await saveTalk(
      data.participants.filter((x) => x.id !== p.id),
      dupLabels as string[],
    );
    await del("meeting_participants", { id: p.id, previousData: p }, { returnPromise: true });
    await save({}, ["participants"]);
    for (const l of dupLabels as string[]) await remember("self_alias", l, { sales_id: self.sales_id ?? null }, meeting.id);
    await done(`Merged ${p.display_name} into you`);
  };

  const add = async (label: string, contactId?: string | number) => {
    await create(
      "meeting_participants",
      {
        data: {
          meeting_id: meeting.id,
          display_name: label,
          contact_id: contactId ?? null,
          role: "attendee",
          spoke: false,
          label_confirmed: true,
        },
      },
      { returnPromise: true },
    );
    await save({}, ["participants"]);
    await done();
  };

  return (
    <Popover>
      <PopoverTrigger
        render={
          <button
            type="button"
            className="inline-flex h-6 items-center gap-1 rounded-full px-2 text-[11.5px] font-medium text-ink-3 hover:bg-hover hover:text-ink max-md:h-9"
          />
        }
      >
        <UserCog className="size-3" /> Edit people
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[22rem] gap-2 bg-surface p-3">
        <div className="eyebrow">People in this call</div>
        <ul className="flex flex-col gap-2">
          {people.map((p) => (
            <li key={p.id} className="flex flex-col gap-1.5 rounded-[8px] border border-hairline p-2">
              <div className="flex items-center justify-between gap-2 text-[13px] text-ink">
                <span className="truncate">
                  {p.role === "self" ? "You" : p.display_name}
                  {p.contact_id != null && <Check className="ml-1 inline size-3 text-good" />}
                </span>
                {p.role !== "self" && (
                  <button
                    type="button"
                    onClick={() => remove(p)}
                    aria-label={`Remove ${p.display_name}`}
                    className="grid size-7 place-items-center rounded-[6px] text-ink-3 hover:bg-brand-red-soft hover:text-brand-red"
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                )}
              </div>
              {p.role !== "self" && (
                <div className="flex flex-wrap gap-1.5">
                  <Picker
                    title="Link to a contact"
                    placeholder="Search contacts"
                    trigger={
                      <span className={cn(chipBase, "border border-border text-ink-2 hover:bg-hover")}>
                        Link contact
                      </span>
                    }
                    options={contactOptions}
                    onPick={(o) => link(p, o.id, o.label)}
                  />
                  {self && (
                    <button
                      type="button"
                      onClick={() => thisIsMe(p)}
                      className={cn(chipBase, "border border-border text-ink-2 hover:bg-hover")}
                    >
                      This is me
                    </button>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
        <Picker
          title="Add a person"
          placeholder="Search contacts or type a name"
          trigger={
            <span className="inline-flex h-7 items-center justify-center gap-1.5 whitespace-nowrap rounded-[8px] border border-border bg-surface px-2 text-[12px] font-medium text-ink [&_svg]:size-3.5 max-md:h-9">
              <Plus /> Add a contact
            </span>
          }
          options={contactOptions}
          onPick={(o) => add(o.label, o.id)}
          onCreate={(name) => add(name)}
          createLabel="Add"
        />
      </PopoverContent>
    </Popover>
  );
};
