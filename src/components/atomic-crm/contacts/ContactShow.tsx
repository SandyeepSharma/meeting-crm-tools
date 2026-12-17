import { useState } from "react";
import {
  InfiniteListBase,
  RecordRepresentation,
  ShowBase,
  useShowContext,
  useTranslate,
} from "ra-core";
import type { ShowBaseProps } from "ra-core";
import { useIsMobile } from "@/hooks/use-mobile";
import { ReferenceField } from "@/components/admin/reference-field";
import { TextField } from "@/components/admin/text-field";
import { Card, CardContent } from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { CalendarPlus, MessageSquare, Pencil, Share2 } from "lucide-react";
import { Link, useNavigate, useSearchParams } from "react-router";

import MobileHeader from "../layout/MobileHeader";
import { MobileContent } from "../layout/MobileContent";
import { CompanyAvatar } from "../companies/CompanyAvatar";
import { NoteCreate, NotesIterator, NotesIteratorMobile } from "../notes";
import { NoteCreateSheet } from "../notes/NoteCreateSheet";
import { TagsListEdit } from "./TagsListEdit";
import { ContactEditSheet } from "./ContactEditSheet";
import { ContactStatusSelector } from "./ContactInputs";
import { ContactPersonalInfo } from "./ContactPersonalInfo";
import { ContactBackgroundInfo } from "./ContactBackgroundInfo";
import { ContactTasksList } from "./ContactTasksList";
import type { Contact } from "../types";
import { Avatar } from "./Avatar";
import { ContactAside } from "./ContactAside";
import { useTrackRecentContact } from "./useRecentContacts";
import { MobileBackButton } from "../misc/MobileBackButton";
import { useConfigurationContext } from "../root/ConfigurationContext";
import { useContactMeetings } from "../wispr/shared/hooks";
import { StatusChip } from "../wispr/shared/ui";
import { ContactTimeline, ContactWisprColumn, ImportanceSelect, RelationshipSelect } from "./ContactWispr";

export const ContactShow = (props: ShowBaseProps = {}) => {
  const isMobile = useIsMobile();

  return (
    <ShowBase
      queryOptions={{
        onError: isMobile
          ? () => {
              {
                /** Disable error notification as the content handles offline */
              }
            }
          : undefined,
      }}
      {...props}
    >
      {isMobile ? <ContactShowContentMobile /> : <ContactShowContent />}
    </ShowBase>
  );
};

const ContactShowErrorMobile = () => {
  const translate = useTranslate();
  return (
    <>
      <MobileHeader>
        <MobileBackButton />
      </MobileHeader>
      <MobileContent>
        <div className="p-4 text-center text-muted-foreground">
          {translate("resources.contacts.show.error_loading")}
        </div>
      </MobileContent>
    </>
  );
};

const MOBILE_TABS = ["notes", "tasks", "details"];

const ContactShowContentMobile = () => {
  const translate = useTranslate();
  // `?tab=tasks` opens a tab directly, e.g. from a global search result
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedTab = searchParams.get("tab");
  const activeTab =
    requestedTab && MOBILE_TABS.includes(requestedTab) ? requestedTab : "notes";
  const { defaultTitle, record, isPending, error } = useShowContext<Contact>();
  const [noteCreateOpen, setNoteCreateOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  useTrackRecentContact();
  if (isPending) return null;
  // The error notification is disabled on mobile, so show the error here,
  // unless a cached record is still available (e.g. offline refetch failure)
  if (!record) return error ? <ContactShowErrorMobile /> : null;

  const taskCount = record.nb_tasks ?? 0;

  return (
    <>
      {/* We need to repeat the note creation sheet here to support the note 
      create button that is rendered when there are no notes. */}
      <NoteCreateSheet
        open={noteCreateOpen}
        onOpenChange={setNoteCreateOpen}
        contact_id={record.id}
      />
      <ContactEditSheet
        open={editOpen}
        onOpenChange={setEditOpen}
        contactId={record.id}
      />
      <MobileHeader>
        <MobileBackButton />
        <div className="flex flex-1 min-w-0">
          <Link to="/contacts" className="flex-1 min-w-0">
            <h1 className="truncate text-xl font-semibold">{defaultTitle}</h1>
          </Link>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="rounded-full"
          aria-label={translate("ra.action.edit")}
          onClick={() => setEditOpen(true)}
        >
          <Pencil className="size-5" />
        </Button>
      </MobileHeader>
      <MobileContent>
        <div className="mb-6">
          <div className="flex items-center mb-4">
            <Avatar />
            <div className="mx-3 flex-1">
              <h2 className="text-2xl font-bold">
                <RecordRepresentation />
              </h2>
              <div className="text-sm text-muted-foreground">
                {record.title && record.company_id != null
                  ? `${translate("resources.contacts.position_at", {
                      title: record.title,
                    })} `
                  : record.title}
                {record.company_id != null && (
                  <ReferenceField
                    source="company_id"
                    reference="companies"
                    link="show"
                  >
                    <TextField source="name" className="underline" />
                  </ReferenceField>
                )}
              </div>
            </div>
            <div>
              <ReferenceField
                source="company_id"
                reference="companies"
                link="show"
                className="no-underline"
              >
                <CompanyAvatar />
              </ReferenceField>
            </div>
          </div>
        </div>

        <Tabs
          value={activeTab}
          onValueChange={(tab) => setSearchParams({ tab }, { replace: true })}
          className="w-full"
        >
          <TabsList className="grid w-full grid-cols-3 h-10">
            <TabsTrigger value="notes">
              {translate("resources.notes.name", { smart_count: 2 })}
            </TabsTrigger>
            <TabsTrigger value="tasks">
              {translate("crm.common.task_count", {
                smart_count: taskCount ?? 0,
              })}
            </TabsTrigger>
            <TabsTrigger value="details">
              {translate("crm.common.details")}
            </TabsTrigger>
          </TabsList>

          <TabsContent value="notes" className="mt-2">
            <InfiniteListBase
              resource="contact_notes"
              filter={{ contact_id: record.id }}
              sort={{ field: "date", order: "DESC" }}
              perPage={25}
              disableSyncWithLocation
              storeKey={false}
              empty={
                <div className="flex flex-col items-center justify-center py-8 text-center">
                  <p className="text-muted-foreground mb-4">
                    {translate("resources.notes.empty")}
                  </p>
                  <Button
                    variant="outline"
                    onClick={() => setNoteCreateOpen(true)}
                  >
                    {translate("resources.notes.action.add")}
                  </Button>
                </div>
              }
              loading={false}
              error={false}
              queryOptions={{
                onError: () => {
                  /** override to hide notification as error case is handled by NotesIteratorMobile */
                },
              }}
            >
              <NotesIteratorMobile contactId={record.id} showStatus />
            </InfiniteListBase>
          </TabsContent>

          <TabsContent value="tasks" className="mt-4">
            <ContactTasksList />
          </TabsContent>

          <TabsContent value="details" className="mt-4">
            <div className="space-y-6">
              <div>
                <h3 className="text-lg font-semibold">
                  {translate("resources.notes.fields.status")}
                </h3>
                <Separator />
                <div className="mt-3 flex flex-col gap-2">
                  <ContactStatusSelector />
                  <ImportanceSelect />
                  <RelationshipSelect />
                </div>
              </div>
              <div>
                <ContactWisprColumn contact={record} />
              </div>
              <div>
                <h3 className="text-lg font-semibold">
                  {translate(
                    "resources.contacts.field_categories.personal_info",
                  )}
                </h3>
                <Separator />
                <div className="mt-3">
                  <ContactPersonalInfo />
                </div>
              </div>
              <div>
                <h3 className="text-lg font-semibold">
                  {translate(
                    "resources.contacts.field_categories.background_info",
                  )}
                </h3>
                <Separator />
                <div className="mt-3">
                  <ContactBackgroundInfo />
                </div>
              </div>
              <div>
                <h3 className="text-lg font-semibold">
                  {translate("resources.tags.name", { smart_count: 2 })}
                </h3>
                <Separator />
                <div className="mt-3">
                  <TagsListEdit />
                </div>
              </div>
            </div>
          </TabsContent>
        </Tabs>
      </MobileContent>
    </>
  );
};

const ContactShowContent = () => {
  const { record, isPending } = useShowContext<Contact>();
  const { wispr } = useConfigurationContext();
  const navigate = useNavigate();
  const [tab, setTab] = useState<"timeline" | "notes">("timeline");
  const { data: lastMeetings } = useContactMeetings(record?.id, 1);
  useTrackRecentContact();
  if (isPending || !record) return null;

  const importance = wispr.importanceLevels.find((l) => l.value === record.importance);
  const relationship = wispr.relationshipTypes.find((l) => l.value === record.relationship_type);
  const lastMeeting = lastMeetings[0];
  const email = record.email_jsonb?.[0]?.email;

  const scheduleFollowUp = () => {
    const el = document.getElementById("next-follow-up");
    el?.scrollIntoView({ behavior: "smooth", block: "center" });
    const input = document.getElementById("next-follow-up-input") as HTMLInputElement | null;
    input?.focus();
    try {
      input?.showPicker?.();
    } catch {
      // showPicker needs a user gesture in some browsers; focus is enough
    }
  };

  return (
    <div className="mx-auto flex max-w-[1240px] gap-8 pb-8">
      <div className="min-w-0 flex-1 flex flex-col gap-5">
        <div className="flex items-start gap-4">
          <Avatar width={40} height={40} />
          <div className="min-w-0 flex-1">
            <h1 className="page-title text-ink">
              <RecordRepresentation />
            </h1>
            <div className="mt-1 flex flex-wrap items-center gap-x-1 text-[13px] text-ink-2">
              {record.title}
              {record.title && record.company_id != null && " at "}
              {record.company_id != null && (
                <ReferenceField source="company_id" reference="companies" link="show">
                  <TextField source="name" className="text-accent-ink" />
                </ReferenceField>
              )}
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              <StatusChip status={record.status} />
              {importance && (
                <span
                  className={
                    record.importance === "urgent"
                      ? "inline-flex h-5 items-center rounded-full bg-brand-red-soft px-2 text-[11px] font-semibold text-brand-red"
                      : record.importance === "attention"
                        ? "inline-flex h-5 items-center rounded-full bg-warn-soft px-2 text-[11px] font-semibold text-warn"
                        : "inline-flex h-5 items-center rounded-full bg-hover px-2 text-[11px] font-semibold text-ink-3"
                  }
                >
                  {importance.label}
                </span>
              )}
              {relationship && (
                <span className="inline-flex h-5 items-center rounded-full border border-hairline px-2 text-[11px] font-medium text-ink-2">
                  {relationship.label}
                </span>
              )}
              <span className="text-[12px] text-ink-3">
                {record.nb_meetings
                  ? `${record.nb_meetings} ${record.nb_meetings === 1 ? "conversation" : "conversations"}`
                  : record.met_in?.length
                    ? `Mentioned on ${record.met_in.length} ${record.met_in.length === 1 ? "call" : "calls"}`
                    : "No calls yet"}
              </span>
            </div>
          </div>
          <ReferenceField source="company_id" reference="companies" link="show" className="no-underline">
            <CompanyAvatar />
          </ReferenceField>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            className="bg-ink text-page hover:bg-ink/90"
            onClick={() =>
              lastMeeting
                ? navigate(`/meetings/${lastMeeting.id}/show?tab=followup`)
                : email
                  ? (window.location.href = `mailto:${email}`)
                  : navigate(`/contacts/${record.id}`)
            }
          >
            <MessageSquare className="size-4" />
            Draft message
          </Button>
          <Button variant="outline" onClick={scheduleFollowUp}>
            <CalendarPlus className="size-4" />
            Schedule follow-up
          </Button>
          <Button variant="outline" onClick={() => navigate(`/graph?focus=${record.id}`)}>
            <Share2 className="size-4" />
            Open in graph
          </Button>
        </div>
        <Card className="rounded-[14px] border-hairline shadow-soft">
          <CardContent>
            {/* NoteCreate refetches the notes list it sits in */}
            <InfiniteListBase
              resource="contact_notes"
              filter={{ contact_id: record.id }}
              sort={{ field: "date", order: "DESC" }}
              perPage={1}
              disableSyncWithLocation
              storeKey={false}
              empty={false}
            >
              <NoteCreate reference="contacts" showStatus />
            </InfiniteListBase>
          </CardContent>
        </Card>
        <div>
          <div className="mb-3 flex items-center gap-4 border-b border-hairline">
            {(["timeline", "notes"] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTab(t)}
                className={
                  "-mb-px border-b-2 pb-2 text-[13px] font-medium " +
                  (tab === t ? "border-ink text-ink" : "border-transparent text-ink-3 hover:text-ink")
                }
              >
                {t === "timeline" ? "Timeline" : "Notes"}
              </button>
            ))}
          </div>
          {tab === "timeline" ? (
            <ContactTimeline contact={record} />
          ) : (
            <InfiniteListBase
              resource="contact_notes"
              filter={{ contact_id: record.id }}
              sort={{ field: "date", order: "DESC" }}
              perPage={25}
              disableSyncWithLocation
              storeKey={false}
              empty={<div className="text-[13px] text-ink-3">No notes yet.</div>}
            >
              <NotesIterator reference="contacts" showStatus />
            </InfiniteListBase>
          )}
        </div>
      </div>
      <ContactAside />
    </div>
  );
};
