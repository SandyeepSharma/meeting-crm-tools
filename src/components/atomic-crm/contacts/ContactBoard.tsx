// People "Board by status" (PRD 7.9, the user's Notion "By Status" view). Drag a card to another
// column to change the person's status.
import { DragDropContext, Draggable, Droppable, type DropResult } from "@hello-pangea/dnd";
import { useGetList, useListContext, useNotify, useUpdate } from "ra-core";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { cn } from "@/lib/utils";

import { useConfigurationContext } from "../root/ConfigurationContext";
import type { Contact } from "../types";
import { dueLabel, todayIso } from "../wispr/shared/dates";
import { Avatarish, StrengthSignal } from "../wispr/shared/ui";
import { MetInLine } from "./MetInLine";

const nameOf = (c: Contact) => `${c.first_name ?? ""} ${c.last_name ?? ""}`.trim();

/** All people matching the list filters (not just the current page). */
export const useAllFilteredContacts = () => {
  const { filterValues } = useListContext();
  return useGetList<Contact>("contacts", {
    pagination: { page: 1, perPage: 1000 },
    sort: { field: "last_seen", order: "DESC" },
    filter: filterValues,
  });
};

export const ContactBoard = () => {
  const { noteStatuses } = useConfigurationContext();
  const { data, isPending } = useAllFilteredContacts();
  const [rows, setRows] = useState<Contact[]>([]);
  const [update] = useUpdate<Contact>();
  const notify = useNotify();
  useEffect(() => {
    if (data) setRows(data);
  }, [data]);

  if (isPending) return <div className="h-[420px] rounded-[14px] bg-hover shimmer" />;

  const onDragEnd = ({ destination, draggableId }: DropResult) => {
    if (!destination) return;
    const contact = rows.find((c) => String(c.id) === draggableId);
    const status = destination.droppableId;
    if (!contact || contact.status === status) return;
    setRows((prev) => prev.map((c) => (c.id === contact.id ? { ...c, status } : c)));
    update(
      "contacts",
      { id: contact.id, data: { status }, previousData: contact },
      {
        mutationMode: "optimistic",
        onError: () => {
          setRows((prev) => prev.map((c) => (c.id === contact.id ? contact : c)));
          notify("Could not change the status", { type: "error" });
        },
      },
    );
  };

  return (
    <DragDropContext onDragEnd={onDragEnd}>
      <div className="flex gap-3 overflow-x-auto pb-2 max-md:snap-x">
        {noteStatuses.map((status) => {
          const people = rows.filter((c) => c.status === status.value);
          return (
            <div
              key={status.value}
              className="flex w-[260px] min-w-[240px] flex-1 shrink-0 flex-col max-md:snap-start"
            >
              <div className="mb-2 flex items-center gap-2 px-1">
                <span
                  className="size-2 rounded-full"
                  style={{ background: status.color }}
                  aria-hidden
                />
                <span className="text-[13px] font-semibold text-ink">{status.label}</span>
                <span className="num text-[12px] text-ink-3">{people.length}</span>
              </div>
              <Droppable droppableId={status.value}>
                {(provided, snapshot) => (
                  <div
                    ref={provided.innerRef}
                    {...provided.droppableProps}
                    className={cn(
                      "flex min-h-[120px] flex-1 flex-col gap-2 rounded-[12px] p-1.5 transition-colors",
                      snapshot.isDraggingOver ? "bg-hover" : "bg-transparent",
                    )}
                  >
                    {people.map((c, index) => (
                      <Draggable key={c.id} draggableId={String(c.id)} index={index}>
                        {(drag, dragSnap) => (
                          <div
                            ref={drag.innerRef}
                            {...drag.draggableProps}
                            {...drag.dragHandleProps}
                          >
                            <PersonTile contact={c} lifted={dragSnap.isDragging} />
                          </div>
                        )}
                      </Draggable>
                    ))}
                    {provided.placeholder}
                  </div>
                )}
              </Droppable>
            </div>
          );
        })}
      </div>
    </DragDropContext>
  );
};

const PersonTile = ({ contact, lifted }: { contact: Contact; lifted: boolean }) => {
  const navigate = useNavigate();
  const late =
    contact.next_follow_up != null && contact.next_follow_up.slice(0, 10) < todayIso();
  return (
    <div
      role="link"
      onClick={() => navigate(`/contacts/${contact.id}/show`)}
      className={cn(
        "block cursor-pointer rounded-[12px] border border-hairline bg-surface p-3 shadow-soft transition-shadow hover:shadow-lift",
        lifted && "rotate-1 shadow-lift",
      )}
    >
      <div className="flex items-center gap-2">
        <Avatarish name={nameOf(contact)} size={28} />
        <div className="min-w-0 flex-1">
          <div className="truncate text-[13.5px] font-medium text-ink">{nameOf(contact)}</div>
          <div className="truncate text-[12px] text-ink-3">
            {contact.company_name ?? contact.title ?? ""}
          </div>
        </div>
        <StrengthSignal strength={contact.network_strength} />
      </div>
      <MetInLine contact={contact} className="mt-1.5" />
      <div className="mt-2 flex items-center justify-between text-[12px] text-ink-3">
        <span>
          {contact.nb_meetings
            ? `${contact.nb_meetings} ${contact.nb_meetings === 1 ? "call" : "calls"}`
            : "No calls yet"}
          {contact.late_count ? (
            <span className="font-semibold text-brand-red">{`, ${contact.late_count} late`}</span>
          ) : null}
        </span>
        {contact.next_follow_up && (
          <span className={cn("num", late && "font-semibold text-brand-red")}>
            {dueLabel(contact.next_follow_up)}
          </span>
        )}
      </div>
    </div>
  );
};
