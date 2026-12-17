import { difference, union } from "lodash";
import {
  type Identifier,
  RecordContextProvider,
  RecordRepresentation,
  useListContext,
  useTimeout,
  useTranslate,
} from "ra-core";
import { type MouseEvent, useCallback, useRef } from "react";
import { Link } from "react-router";
import { ReferenceField } from "@/components/admin/reference-field";
import { TextField } from "@/components/admin/text-field";
import { Checkbox } from "@/components/ui/checkbox";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { RotateCcw } from "lucide-react";

import { cn } from "@/lib/utils";
import { Status } from "../misc/Status";
import { useConfigurationContext } from "../root/ConfigurationContext";
import { dueLabel, relativeTime, todayIso } from "../wispr/shared/dates";
import { StrengthSignal } from "../wispr/shared/ui";
import type { Contact } from "../types";
import { Avatar } from "./Avatar";
import { MetInLine } from "./MetInLine";
import { TagsList } from "./TagsList";

export const ContactListContent = () => {
  const translate = useTranslate();
  const {
    data: contacts,
    error,
    isPending,
    onToggleItem,
    onSelect,
    selectedIds,
  } = useListContext<Contact>();
  const lastSelected = useRef<Identifier | null>(null);

  // Handle shift+click to select a range of rows
  const handleToggleItem = useCallback(
    (id: Identifier, event: MouseEvent) => {
      if (!contacts) return;

      const ids = contacts.map((contact) => contact.id);
      const lastSelectedIndex = lastSelected.current
        ? ids.indexOf(lastSelected.current)
        : -1;

      if (event.shiftKey && lastSelectedIndex !== -1) {
        const index = ids.indexOf(id);
        const idsBetweenSelections = ids.slice(
          Math.min(lastSelectedIndex, index),
          Math.max(lastSelectedIndex, index) + 1,
        );

        const isClickedItemSelected = selectedIds?.includes(id);
        const newSelectedIds = isClickedItemSelected
          ? difference(selectedIds, idsBetweenSelections)
          : union(selectedIds, idsBetweenSelections);

        onSelect?.(newSelectedIds);
      } else {
        onToggleItem(id);
      }

      lastSelected.current = id;
    },
    [contacts, selectedIds, onSelect, onToggleItem],
  );

  if (isPending) {
    return <Skeleton className="w-full h-9" />;
  }

  if (error) {
    return null;
  }

  return (
    <div className="md:divide-y md:divide-hairline">
      <ContactListHeader />
      {contacts.map((contact) => (
        <RecordContextProvider key={contact.id} value={contact}>
          <ContactItemContent
            contact={contact}
            handleToggleItem={handleToggleItem}
          />
        </RecordContextProvider>
      ))}

      {contacts.length === 0 && (
        <div className="p-4">
          <div className="text-muted-foreground">
            {translate("resources.contacts.empty.title", {})}
          </div>
        </div>
      )}
    </div>
  );
};

const ContactItemContent = ({
  contact,
  handleToggleItem,
}: {
  contact: Contact;
  handleToggleItem: (id: Identifier, event: MouseEvent) => void;
}) => {
  const translate = useTranslate();
  const { selectedIds } = useListContext<Contact>();
  const { wispr } = useConfigurationContext();
  const importance = wispr.importanceLevels.find(
    (l) => l.value === contact.importance,
  );
  const lastTouch = contact.last_meeting_at ?? contact.last_seen;
  const followUpLate =
    contact.next_follow_up != null &&
    contact.next_follow_up.slice(0, 10) < todayIso();

  return (
    <div className="flex flex-row items-center pl-1 pr-4 py-1.5 hover:bg-hover transition-colors first:rounded-t-[14px] last:rounded-b-[14px]">
      <div
        className="px-3 py-3 flex items-center cursor-pointer"
        onClick={(e) => handleToggleItem(contact.id, e)}
      >
        <Checkbox
          className="cursor-pointer"
          checked={selectedIds.includes(contact.id)}
        />
      </div>
      <Link
        to={`/contacts/${contact.id}/show`}
        className="flex-1 min-w-0 flex flex-row gap-3 items-center no-underline"
      >
        <Avatar />
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <span className="truncate text-[14px] font-medium text-ink">
              {`${contact.first_name} ${contact.last_name ?? ""}`}
            </span>
            {importance && contact.importance !== "low" && (
              <span
                className={cn(
                  "shrink-0 rounded-full px-1.5 text-[10.5px] font-semibold leading-[18px]",
                  contact.importance === "urgent"
                    ? "bg-brand-red-soft text-brand-red"
                    : "bg-warn-soft text-warn",
                )}
              >
                {importance.label}
              </span>
            )}
          </div>
          {contact.title || contact.company_id != null || contact.nb_tasks ? (
            <div className="truncate text-[12.5px] text-ink-3">
              {contact.title && contact.company_id != null
                ? `${translate("resources.contacts.position_at", {
                    title: contact.title,
                  })} `
                : contact.title}
              {contact.company_id != null &&
                (contact.company_name ?? (
                  <ReferenceField
                    source="company_id"
                    reference="companies"
                    link={false}
                  >
                    <TextField source="name" />
                  </ReferenceField>
                ))}
              {contact.nb_tasks
                ? `, ${translate("crm.common.task_count", {
                    smart_count: contact.nb_tasks,
                  })}`
                : ""}
              {contact.late_count ? (
                <span className="font-semibold text-brand-red">
                  {`, ${contact.late_count} late`}
                </span>
              ) : null}
              &nbsp;&nbsp;
              <TagsList />
            </div>
          ) : null}
          <MetInLine contact={contact} />
        </div>
        <div
          className="hidden md:flex w-[150px] shrink-0 items-center justify-end gap-2 text-[12.5px] text-ink-3"
          title={lastTouch ?? undefined}
        >
          {lastTouch ? relativeTime(lastTouch) : ""}
          <Status status={contact.status} />
        </div>
        <div
          className={cn(
            "hidden md:block w-[96px] shrink-0 text-right text-[12.5px] num",
            followUpLate ? "font-semibold text-brand-red" : "text-ink-2",
          )}
          title="Next follow-up"
        >
          {contact.next_follow_up ? dueLabel(contact.next_follow_up) : ""}
        </div>
        <div className="hidden md:flex w-[28px] shrink-0 justify-end">
          <StrengthSignal strength={contact.network_strength} />
        </div>
        <div className="md:hidden flex flex-col items-end gap-1 text-[12px]">
          <Status status={contact.status} />
          {contact.next_follow_up && (
            <span className={cn("num", followUpLate ? "text-brand-red font-semibold" : "text-ink-3")}>
              {dueLabel(contact.next_follow_up)}
            </span>
          )}
        </div>
      </Link>
    </div>
  );
};

/** Column labels above the People table. */
export const ContactListHeader = () => (
  <div className="hidden md:flex items-center pl-[52px] pr-4 pt-3 pb-1 eyebrow">
    <span className="flex-1 pl-[52px]">Person</span>
    <span className="w-[150px] text-right">Last touch</span>
    <span className="w-[96px] text-right">Follow up</span>
    <span className="w-[28px]" />
  </div>
);

export const ContactListContentMobile = () => {
  const translate = useTranslate();
  const {
    data: contacts,
    error,
    isPending,
    refetch,
  } = useListContext<Contact>();
  const oneSecondHasPassed = useTimeout(1000);

  if (isPending) {
    if (!oneSecondHasPassed) {
      return null;
    }
    return (
      <>
        {[...Array(5)].map((_, index) => (
          <div
            key={index}
            className="flex flex-row items-center py-2 hover:bg-muted transition-colors first:rounded-t-xl last:rounded-b-xl"
          >
            <div className="flex flex-row gap-4 items-center mr-4">
              <Skeleton className="w-10 h-10 rounded-full" />
            </div>
            <div className="flex-1 min-w-0">
              <Skeleton className="w-32 h-5 mb-2" />
              <Skeleton className="w-48 h-4" />
            </div>
          </div>
        ))}
      </>
    );
  }

  if (error && !contacts) {
    return (
      <div className="p-4">
        <div className="text-center text-muted-foreground mb-4">
          {translate("resources.contacts.list.error_loading")}
        </div>
        <div className="text-center mt-2">
          <Button
            onClick={() => {
              refetch();
            }}
          >
            <RotateCcw />
            {translate("crm.common.retry")}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="md:divide-y">
      {contacts.map((contact) => (
        <RecordContextProvider key={contact.id} value={contact}>
          <ContactItemContentMobile contact={contact} />
        </RecordContextProvider>
      ))}
      {contacts.length === 0 && (
        <div className="p-4">
          <div className="text-muted-foreground">
            {translate("resources.contacts.empty.title")}
          </div>
        </div>
      )}
    </div>
  );
};

const ContactItemContentMobile = ({ contact }: { contact: Contact }) => {
  const translate = useTranslate();
  return (
    <Link
      to={`/contacts/${contact.id}/show`}
      className="flex flex-row gap-4 items-center py-2 hover:bg-muted transition-colors"
    >
      <Avatar />
      <div className="flex flex-col grow justify-between">
        <div className="flex-1 min-w-0">
          <div className="flex justify-between">
            <div className="font-medium">
              <RecordRepresentation />
            </div>
            <Status status={contact.status} />
          </div>
          <div className="text-sm text-muted-foreground">
            <div className="flex flex-col gap-1">
              <span>
                {contact.title && contact.company_id != null
                  ? `${translate("resources.contacts.position_at", {
                      title: contact.title,
                    })} `
                  : contact.title}
                {contact.company_id != null && (
                  <ReferenceField
                    source="company_id"
                    reference="companies"
                    link={false}
                  >
                    <TextField source="name" />
                  </ReferenceField>
                )}
              </span>
              {contact.nb_tasks ? (
                <span>
                  {translate("crm.common.task_count", {
                    smart_count: contact.nb_tasks,
                  })}
                </span>
              ) : null}
              <MetInLine contact={contact} />
            </div>
          </div>
        </div>
      </div>
    </Link>
  );
};
