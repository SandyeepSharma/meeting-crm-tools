import jsonExport from "jsonexport/dist";
import { useEffect } from "react";
import { useSearchParams } from "react-router";
import { CalendarDays, KanbanSquare, List as ListIcon } from "lucide-react";
import {
  downloadCSV,
  InfiniteListBase,
  useGetIdentity,
  useListContext,
  useStore,
  useTranslate,
  type Exporter,
} from "ra-core";
import { BulkActionsToolbar } from "@/components/admin/bulk-actions-toolbar";
import { BulkDeleteButton } from "@/components/admin/bulk-delete-button";
import { BulkExportButton } from "@/components/admin/bulk-export-button";
import { CreateButton } from "@/components/admin/create-button";
import { ExportButton } from "@/components/admin/export-button";
import { List } from "@/components/admin/list";
import { SelectAllButton } from "@/components/admin/select-all-button";
import { SortButton } from "@/components/admin/sort-button";
import { Card } from "@/components/ui/card";

import type { Company, Contact, Sale, Tag } from "../types";
import { BulkTagButton } from "./BulkTagButton";
import { ContactEmpty } from "./ContactEmpty";
import { DataImportButton } from "../dataImport/DataImportButton";
import {
  ContactListContent,
  ContactListContentMobile,
} from "./ContactListContent";
import { ContactListFilter } from "./ContactListFilter";
import { TopToolbar } from "../layout/TopToolbar";
import { InfinitePagination } from "../misc/InfinitePagination";
import MobileHeader from "../layout/MobileHeader";
import { MobileContent } from "../layout/MobileContent";
import { PageHeader } from "../wispr/shared/ui";
import { Segmented } from "../wispr/calendar/controls";
import { FollowUpCalendar } from "../wispr/calendar/FollowUpCalendar";
import { ContactBoard, useAllFilteredContacts } from "./ContactBoard";
import { FilterPills } from "../wispr/shared/FilterPills";
import { PeopleSourceTabs } from "./PeopleSourceTabs";

type PeopleView = "table" | "board" | "followup";

export const ContactList = () => {
  const { identity } = useGetIdentity();

  if (!identity) return null;

  return (
    <List
      title={false}
      actions={false}
      perPage={25}
      sort={{ field: "last_seen", order: "DESC" }}
      exporter={exporter}
    >
      <ContactListLayoutDesktop />
    </List>
  );
};

const ContactListLayoutDesktop = () => {
  const { data, isPending, filterValues, total } = useListContext();
  const [view, setView] = usePeopleView();

  const hasFilters = filterValues && Object.keys(filterValues).length > 0;

  if (isPending) return null;

  if (!data?.length && !hasFilters) return <ContactEmpty />;

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        className="mb-0"
        title="People"
        subtitle={`${total ?? 0} ${total === 1 ? "person" : "people"}${hasFilters ? " match these filters" : ""}`}
        actions={
          <>
            <Segmented<PeopleView>
              value={view}
              onChange={setView}
              options={[
                { value: "table", label: "Table", icon: <ListIcon className="size-3.5" /> },
                { value: "board", label: "By status", icon: <KanbanSquare className="size-3.5" /> },
                { value: "followup", label: "Follow-ups", icon: <CalendarDays className="size-3.5" /> },
              ]}
            />
            <ContactListActions />
          </>
        }
      />
      <div className="flex flex-row gap-8 max-md:flex-col max-md:gap-3">
        <ContactListFilter />
        <div className="w-full min-w-0 flex flex-col gap-4">
          <PeopleSourceTabs />
          <FilterPills />
          {view === "board" ? (
            <ContactBoard />
          ) : view === "followup" ? (
            <PeopleFollowUps />
          ) : (
            <Card className="py-0 gap-0 rounded-[14px] border-hairline shadow-soft">
              <ContactListContent />
            </Card>
          )}
        </div>
        <BulkActionsToolbar>
          <ContactBulkActionButtons />
        </BulkActionsToolbar>
      </div>
    </div>
  );
};

/** View lives in the store so it sticks; `?view=board` deep links to a view. */
const usePeopleView = () => {
  const [params] = useSearchParams();
  const [view, setView] = useStore<PeopleView>("contacts.view", "table");
  const fromUrl = params.get("view");
  useEffect(() => {
    if (fromUrl === "table" || fromUrl === "board" || fromUrl === "followup") {
      setView(fromUrl);
    }
  }, [fromUrl, setView]);
  return [view, setView] as const;
};

const PeopleFollowUps = () => {
  const { data } = useAllFilteredContacts();
  return <FollowUpCalendar contacts={data ?? []} />;
};

const ContactBulkActionButtons = () => (
  <>
    <SelectAllButton />
    <BulkTagButton />
    <BulkExportButton />
    <BulkDeleteButton />
  </>
);

const ContactListActions = () => (
  <TopToolbar className="flex-wrap max-md:justify-start">
    <SortButton fields={["first_name", "last_name", "last_seen"]} />
    <DataImportButton resource="contacts" />
    <ExportButton exporter={exporter} />
    <CreateButton />
  </TopToolbar>
);

export const ContactListMobile = () => {
  const { identity } = useGetIdentity();
  if (!identity) return null;

  return (
    <InfiniteListBase
      perPage={25}
      sort={{ field: "last_seen", order: "DESC" }}
      exporter={exporter}
      queryOptions={{
        onError: () => {
          /* Disable error notification as ContactListLayoutMobile handles it */
        },
      }}
    >
      <ContactListLayoutMobile />
    </InfiniteListBase>
  );
};

const ContactListLayoutMobile = () => {
  const translate = useTranslate();
  const { isPending, data, error, filterValues, displayedFilters, setFilters } =
    useListContext();

  // No search box here to show or clear a name search set on desktop or in a URL
  const { q, ...filtersWithoutSearch } = filterValues ?? {};
  useEffect(() => {
    if (q != null) {
      setFilters(filtersWithoutSearch, displayedFilters);
    }
  });

  const hasFilters = filterValues && Object.keys(filterValues).length > 0;

  if (!isPending && !data?.length && !hasFilters) return <ContactEmpty />;

  return (
    <div>
      <MobileHeader>
        {/* No name search here: the header's global search finds contacts */}
        <div className="flex flex-1 items-center justify-between">
          <h1 className="text-xl font-semibold">
            {translate("resources.contacts.name", { smart_count: 2 })}
          </h1>
          <ContactListFilter />
        </div>
      </MobileHeader>
      <MobileContent>
        <PeopleSourceTabs />
        <FilterPills className="mb-3" />
        <ContactListContentMobile />
        {!error && (
          <div className="flex justify-center">
            <InfinitePagination />
          </div>
        )}
      </MobileContent>
    </div>
  );
};

const exporter: Exporter<Contact> = async (records, fetchRelatedRecords) => {
  const companies = await fetchRelatedRecords<Company>(
    records,
    "company_id",
    "companies",
  );
  const sales = await fetchRelatedRecords<Sale>(records, "sales_id", "sales");
  const tags = await fetchRelatedRecords<Tag>(records, "tags", "tags");

  const contacts = records.map((contact) => {
    const exportedContact = {
      ...contact,
      company:
        contact.company_id != null
          ? companies[contact.company_id].name
          : undefined,
      sales:
        contact.sales_id != null
          ? `${sales[contact.sales_id].first_name} ${sales[contact.sales_id].last_name}`
          : undefined,
      tags: contact.tags.map((tagId) => tags[tagId].name).join(", "),
      email_work: contact.email_jsonb?.find((email) => email.type === "Work")
        ?.email,
      email_home: contact.email_jsonb?.find((email) => email.type === "Home")
        ?.email,
      email_other: contact.email_jsonb?.find((email) => email.type === "Other")
        ?.email,
      email_jsonb: JSON.stringify(contact.email_jsonb),
      email_fts: undefined,
      phone_work: contact.phone_jsonb?.find((phone) => phone.type === "Work")
        ?.number,
      phone_home: contact.phone_jsonb?.find((phone) => phone.type === "Home")
        ?.number,
      phone_other: contact.phone_jsonb?.find((phone) => phone.type === "Other")
        ?.number,
      phone_jsonb: JSON.stringify(contact.phone_jsonb),
      phone_fts: undefined,
      // Wispr fields: custom template fields stay one JSON cell so import can read them back
      custom: JSON.stringify(contact.custom ?? {}),
      introduced_by: contact.introduced_by_contact_id ?? undefined,
      met_by_sales_ids: (contact.met_by_sales_ids ?? []).join(" "),
    };
    delete exportedContact.email_fts;
    delete exportedContact.phone_fts;
    return exportedContact;
  });
  return jsonExport(contacts, {}, (_err: any, csv: string) => {
    downloadCSV(csv, "contacts");
  });
};
