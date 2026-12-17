import jsonExport from "jsonexport/dist";
import {
  downloadCSV,
  useGetIdentity,
  useListContext,
  useTranslate,
  type Exporter,
} from "ra-core";
import { CreateButton } from "@/components/admin/create-button";
import { ExportButton } from "@/components/admin/export-button";
import { List } from "@/components/admin/list";
import { ListPagination } from "@/components/admin/list-pagination";
import { SortButton } from "@/components/admin/sort-button";

import { DataImportButton } from "../dataImport/DataImportButton";
import { TopToolbar } from "../layout/TopToolbar";
import { CompanyEmpty } from "./CompanyEmpty";
import { CompanyListFilter } from "./CompanyListFilter";
import { ImageList } from "./GridList";
import { PageHeader } from "../wispr/shared/ui";
import { FilterPills } from "../wispr/shared/FilterPills";
import type { Company } from "../types";

/** CSV export, with source and the template custom fields flattened so import can read them. */
const companyExporter: Exporter<Company> = (records) =>
  jsonExport(
    records.map((c) => ({
      ...c,
      logo: c.logo?.src,
      source: (c.source ?? []).join(", "),
      custom: JSON.stringify(c.custom ?? {}),
      context_links: (c.context_links ?? []).join(" "),
      met_by_sales_ids: (c.met_by_sales_ids ?? []).join(" "),
    })),
    {},
    (_err: unknown, csv: string) => downloadCSV(csv, "companies"),
  );

export const CompanyList = () => {
  const { identity } = useGetIdentity();
  if (!identity) return null;
  return (
    <List
      title={false}
      perPage={25}
      sort={{ field: "name", order: "ASC" }}
      actions={false}
      exporter={companyExporter}
      pagination={<ListPagination rowsPerPageOptions={[10, 25, 50, 100]} />}
    >
      <CompanyListLayout />
    </List>
  );
};

const CompanyListLayout = () => {
  const { data, isPending, filterValues, total } = useListContext();
  const hasFilters = filterValues && Object.keys(filterValues).length > 0;

  if (isPending) return null;
  if (!data?.length && !hasFilters) return <CompanyEmpty />;

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        className="mb-0"
        title="Companies"
        subtitle={`${total ?? 0} ${total === 1 ? "company" : "companies"}${hasFilters ? " match these filters" : ""}`}
        actions={<CompanyListActions />}
      />
      <div className="w-full flex flex-row gap-8">
        <CompanyListFilter />
        <div className="flex flex-col flex-1 gap-4 min-w-0">
          <FilterPills />
          <ImageList />
        </div>
      </div>
    </div>
  );
};

const CompanyListActions = () => {
  const translate = useTranslate();
  return (
    <TopToolbar className="flex-wrap">
      <SortButton fields={["name", "created_at", "nb_contacts"]} />
      <DataImportButton resource="companies" />
      <ExportButton exporter={companyExporter} />
      <CreateButton
        label={translate("resources.companies.action.new", {
          _: "New Company",
        })}
      />
    </TopToolbar>
  );
};
