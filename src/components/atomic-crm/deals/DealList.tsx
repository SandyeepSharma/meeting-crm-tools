import type { ReactNode } from "react";
import type { InputProps } from "ra-core";
import { FilterPills } from "../wispr/shared/FilterPills";
import {
  useCanAccess,
  useGetIdentity,
  useListContext,
  useTranslate,
} from "ra-core";
import { matchPath, useLocation } from "react-router";
import { AutocompleteArrayInput } from "@/components/admin/autocomplete-array-input";
import { AutocompleteInput } from "@/components/admin/autocomplete-input";
import { CreateButton } from "@/components/admin/create-button";
import { ExportButton } from "@/components/admin/export-button";
import { List } from "@/components/admin/list";
import { ReferenceInput } from "@/components/admin/reference-input";
import { FilterButton } from "@/components/admin/filter-form";
import { SearchInput } from "@/components/admin/search-input";

import { DataImportButton } from "../dataImport/DataImportButton";
import { useConfigurationContext } from "../root/ConfigurationContext";
import { TopToolbar } from "../layout/TopToolbar";
import { AccountManagerInput } from "../sales/AccountManagerInput";
import { DealArchivedList } from "./DealArchivedList";
import { formatMoney } from "../wispr/shared/money";
import type { Deal } from "../types";
import { DealCreate } from "./DealCreate";
import { DealEdit } from "./DealEdit";
import { DealEmpty } from "./DealEmpty";
import { DealListContent } from "./DealListContent";
import { DealShow } from "./DealShow";
import { OnlyMineInput } from "./OnlyMineInput";

const DealList = () => {
  const { identity } = useGetIdentity();
  const { dealCategories } = useConfigurationContext();
  const translate = useTranslate();
  const { canAccess: canAccessSalesList, isPending } = useCanAccess({
    resource: "sales",
    action: "list",
  });

  if (!identity) return null;

  const dealFilters = [
    <SearchInput source="q" alwaysOn />,
    <ReferenceInput source="company_id" reference="companies">
      <AutocompleteInput
        label={false}
        placeholder={translate("resources.deals.fields.company_id")}
      />
    </ReferenceInput>,
    <WrapperField
      source="categories@ov"
      label="resources.deals.fields.categories"
    >
      <AutocompleteArrayInput
        source="categories@ov"
        label={false}
        placeholder={translate("resources.deals.fields.categories")}
        // deals having any of the selected categories
        parse={(values: string[]) =>
          values?.length
            ? `{${values.map((value) => `"${value}"`).join(",")}}`
            : undefined
        }
        format={(value?: string) => value?.match(/[^{}",]+/g) ?? []}
        choices={dealCategories}
        optionText="label"
        optionValue="value"
      />
    </WrapperField>,
    ...(isPending
      ? []
      : [
          canAccessSalesList ? (
            <AccountManagerInput source="sales_id" alwaysOn />
          ) : (
            <OnlyMineInput source="sales_id" alwaysOn />
          ),
        ]),
  ];

  return (
    <List
      perPage={100}
      filter={{ "archived_at@is": null }}
      title={<DealsTitle />}
      sort={{ field: "index", order: "DESC" }}
      filters={dealFilters}
      actions={<DealActions />}
      pagination={null}
    >
      <DealLayout />
    </List>
  );
};

const DealLayout = () => {
  const location = useLocation();
  const matchCreate = matchPath("/deals/create", location.pathname);
  const matchShow = matchPath("/deals/:id/show", location.pathname);
  const matchEdit = matchPath("/deals/:id", location.pathname);

  const { data, isPending, filterValues } = useListContext();
  const hasFilters = filterValues && Object.keys(filterValues).length > 0;

  if (isPending) return null;
  if (!data?.length && !hasFilters)
    return (
      <>
        <DealEmpty>
          <DealShow open={!!matchShow} id={matchShow?.params.id} />
          <DealArchivedList />
        </DealEmpty>
      </>
    );

  return (
    <div className="w-full">
      <FilterPills className="mb-3" />
      <DealListContent />
      <DealArchivedList />
      <DealCreate open={!!matchCreate} />
      <DealEdit open={!!matchEdit && !matchCreate} id={matchEdit?.params.id} />
      <DealShow open={!!matchShow} id={matchShow?.params.id} />
    </div>
  );
};

/** "Deals" with open count and pipeline value, per currency (PRD 7.11). */
const DealsTitle = () => {
  const { data } = useListContext<Deal>();
  const { dealPipelineStatuses, currency } = useConfigurationContext();
  const open = (data ?? []).filter(
    (d) => !dealPipelineStatuses.includes(d.stage) && d.stage !== "lost" && d.stage !== "discarded",
  );
  const totals = new Map<string, number>();
  for (const d of open) {
    if (!d.amount) continue;
    const c = d.currency ?? currency;
    totals.set(c, (totals.get(c) ?? 0) + d.amount);
  }
  const value = [...totals.entries()].map(([c, a]) => formatMoney(a, c)).join(" + ");
  return (
    <span className="flex flex-col">
      <span className="page-title text-ink">Deals</span>
      <span className="mt-1 text-[13px] font-normal tracking-normal text-ink-3">
        {`${open.length} open`}
        {value ? `, ${value} in the pipeline` : ""}
      </span>
    </span>
  );
};

const DealActions = () => (
  <TopToolbar>
    <FilterButton />
    <DataImportButton resource="deals" />
    <ExportButton />
    <CreateButton label="resources.deals.action.new" />
  </TopToolbar>
);

/**
 *
 * Used so that label of filters can be inferred for the select display,
 * but not be displayed when showing the input.
 */
const WrapperField = ({ children }: InputProps & { children: ReactNode }) =>
  children;

export default DealList;
