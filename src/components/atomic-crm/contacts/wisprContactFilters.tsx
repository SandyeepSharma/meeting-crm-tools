// Wispr CRM filters for the People list (PRD 7.9). Every filter targets a real column of
// contacts_summary so it runs on the server.
import { endOfWeek, format } from "date-fns";
import { AlarmClock, Building2, Flame, Handshake, Mic } from "lucide-react";
import { useGetList } from "ra-core";
import { ToggleFilterButton } from "@/components/admin/toggle-filter-button";
import { useIsMobile } from "@/hooks/use-mobile";

import { FilterCategory } from "../filters/FilterCategory";
import { useConfigurationContext } from "../root/ConfigurationContext";
import type { Company, Sale } from "../types";
import { todayIso } from "../wispr/shared/dates";

const btn = "w-auto md:w-full justify-between h-10 md:h-8";

export const ImportanceFilter = () => {
  const { wispr } = useConfigurationContext();
  const isMobile = useIsMobile();
  return (
    <FilterCategory label="Importance" icon={<Flame />}>
      {wispr.importanceLevels.map((level) => (
        <ToggleFilterButton
          key={level.value}
          className={btn}
          label={level.label}
          value={{ importance: level.value }}
          size={isMobile ? "lg" : undefined}
        />
      ))}
    </FilterCategory>
  );
};

export const RelationshipFilter = () => {
  const { wispr } = useConfigurationContext();
  const isMobile = useIsMobile();
  return (
    <FilterCategory label="Relationship" icon={<Handshake />}>
      {wispr.relationshipTypes.map((type) => (
        <ToggleFilterButton
          key={type.value}
          className={btn}
          label={type.label}
          value={{ relationship_type: type.value }}
          size={isMobile ? "lg" : undefined}
        />
      ))}
    </FilterCategory>
  );
};

export const FollowUpFilter = () => {
  const isMobile = useIsMobile();
  const today = todayIso();
  const weekEnd = format(endOfWeek(new Date(), { weekStartsOn: 1 }), "yyyy-MM-dd");
  return (
    <FilterCategory label="Next follow-up" icon={<AlarmClock />}>
      <ToggleFilterButton
        className={btn}
        label="Overdue"
        value={{
          "next_follow_up@lt": today,
          "next_follow_up@gte": undefined,
          "next_follow_up@lte": undefined,
        }}
        size={isMobile ? "lg" : undefined}
      />
      <ToggleFilterButton
        className={btn}
        label="This week"
        value={{
          "next_follow_up@lt": undefined,
          "next_follow_up@gte": today,
          "next_follow_up@lte": weekEnd,
        }}
        size={isMobile ? "lg" : undefined}
      />
    </FilterCategory>
  );
};

/** "Who took the meeting": team members who met the person or company (met_by_sales_ids). */
export const MetByFilter = () => {
  const isMobile = useIsMobile();
  const { data: sales } = useGetList<Sale>("sales", {
    pagination: { page: 1, perPage: 20 },
    sort: { field: "first_name", order: "ASC" },
    filter: { "disabled@neq": true },
  });
  if (!sales?.length) return null;
  return (
    <FilterCategory label="Who took the meeting" icon={<Mic />}>
      {sales.map((sale) => (
        <ToggleFilterButton
          key={sale.id}
          className={btn}
          label={
            <span className="min-w-0 truncate">
              {`${sale.first_name} ${sale.last_name}`.trim()}
            </span>
          }
          value={{ "met_by_sales_ids@cs": `{${sale.id}}` }}
          size={isMobile ? "lg" : undefined}
        />
      ))}
    </FilterCategory>
  );
};

export const CompanyFilter = () => {
  const isMobile = useIsMobile();
  const { data: companies } = useGetList<Company>("companies", {
    pagination: { page: 1, perPage: 12 },
    sort: { field: "nb_contacts", order: "DESC" },
  });
  if (!companies?.length) return null;
  return (
    <FilterCategory label="Company" icon={<Building2 />}>
      {companies.map((company) => (
        <ToggleFilterButton
          key={company.id}
          className={btn}
          label={<span className="min-w-0 truncate">{company.name}</span>}
          value={{ company_id: company.id }}
          size={isMobile ? "lg" : undefined}
        />
      ))}
    </FilterCategory>
  );
};
