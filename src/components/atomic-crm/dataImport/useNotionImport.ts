// Importers behind the "Notion Apply" preset (PRD 9.4).
import { useCallback } from "react";
import { useDataProvider, useGetIdentity } from "ra-core";

import type { ContactImportSchema } from "../contacts/useContactImport";
import { useContactImport } from "../contacts/useContactImport";
import { useConfigurationContext } from "../root/ConfigurationContext";
import type { Company, Deal } from "../types";
import { createEachRow } from "./createEachRow";
import { mapNotionCompany, mapNotionPerson } from "./notionPreset";
import type { ProcessImportBatch } from "./types";
import { customOf, priorityOf, sourcesOf } from "./useCompanyImport";

export function useNotionPeopleImport(): ProcessImportBatch {
  const processContacts = useContactImport();
  return useCallback(
    (batch) =>
      processContacts(batch.map(mapNotionPerson) as unknown as ContactImportSchema[]),
    [processContacts],
  );
}

/**
 * A Notion company row becomes a company, plus a deal in its Deal stage (the "Job hunting /
 * outreach" pipeline). A stage missing from the configured pipeline is kept as its slug so the
 * deal is not lost; apply the Job hunting template in Settings to show those columns.
 */
export function useNotionCompanyImport(): ProcessImportBatch {
  const dataProvider = useDataProvider();
  const { identity } = useGetIdentity();
  const { dealStages } = useConfigurationContext();
  return useCallback(
    (batch) =>
      createEachRow(
        batch.map(async (row) => {
          const { company, deal } = mapNotionCompany(row);
          if (!company.name) throw new Error("A Notion company row has no name");
          const { data: created } = await dataProvider.create<Company>("companies", {
            data: {
              name: String(company.name),
              website: company.website ?? undefined,
              description: company.description ?? undefined,
              priority: priorityOf(company.priority) as Company["priority"],
              funding_stage: company.funding_stage ?? undefined,
              source: sourcesOf(company.source),
              stage_entered_at: company.stage_entered_at
                ? `${company.stage_entered_at}T00:00:00.000Z`
                : new Date().toISOString(),
              custom: customOf(company.custom),
              sales_id: identity?.id,
              created_at: new Date().toISOString(),
            } as Partial<Company>,
          });
          if (!deal) return created;
          const stage =
            dealStages.find((s) => s.value === deal.stage || s.label.toLowerCase() === deal.stage.replace(/-/g, " "))
              ?.value ?? deal.stage;
          await dataProvider.create<Deal>("deals", {
            data: {
              name: deal.name,
              company_id: created.id,
              contact_ids: [],
              stage,
              categories: deal.category ? [deal.category] : [],
              amount: deal.amount ?? null,
              currency: "INR",
              index: 0,
              sales_id: identity?.id,
              created_at: deal.created_at ? `${deal.created_at}T00:00:00.000Z` : new Date().toISOString(),
              updated_at: new Date().toISOString(),
              stage_entered_at: created.stage_entered_at ?? new Date().toISOString(),
            } as unknown as Partial<Deal>,
          });
          return created;
        }),
      ),
    [dataProvider, identity?.id, dealStages],
  );
}
