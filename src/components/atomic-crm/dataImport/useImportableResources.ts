import { useResourceDefinitions } from "ra-core";

import type { ContactImportSchema } from "../contacts/useContactImport";
import { useContactImport } from "../contacts/useContactImport";
import companiesSampleCsv from "./companies_sample.csv?raw";
import dealsSampleCsv from "./deals_sample.csv?raw";
import contactsSampleCsv from "../contacts/contacts_export.csv?raw";
import type { ImportableResource } from "./types";
import { useCompanyImport } from "./useCompanyImport";
import { useDealImport } from "./useDealImport";
import notionPeopleSampleCsv from "./notion_people_sample.csv?raw";
import notionCompaniesSampleCsv from "./notion_companies_sample.csv?raw";
import {
  useNotionCompanyImport,
  useNotionPeopleImport,
} from "./useNotionImport";

/** Every resource a CSV can be imported into, in the order the dialog offers them. */
export const IMPORTABLE_RESOURCES = ["contacts", "companies", "deals"] as const;

export type ImportableResourceName = (typeof IMPORTABLE_RESOURCES)[number];

/**
 * The importable resources, restricted to those the running Admin registers:
 * the mobile app has no deals screens, so it must not offer to import records
 * the user would never be able to see.
 */
export function useImportableResources(): ImportableResource[] {
  const processContacts = useContactImport();
  const processCompanies = useCompanyImport();
  const processDeals = useDealImport();
  const processNotionPeople = useNotionPeopleImport();
  const processNotionCompanies = useNotionCompanyImport();
  const definitions = useResourceDefinitions();

  const resources: ImportableResource[] = [
    {
      name: "contacts",
      sampleCsv: contactsSampleCsv,
      textColumns: ["phone_work", "phone_home", "phone_other"],
      // The contact importer predates the shared ImportRow type and declares
      // its own all-string schema; it reads the same parsed cells.
      processBatch: (batch) => processContacts(batch as ContactImportSchema[]),
      presets: [
        {
          key: "notion-apply",
          label: "Notion Apply (People database)",
          description:
            "Reads a CSV export of the Notion People database: Importance, T Next when, Relation with me and Notes map to the CRM fields, Status goes to the outreach status.",
          sampleCsv: notionPeopleSampleCsv,
          sampleName: "notion_people_sample.csv",
          processBatch: processNotionPeople,
        },
      ],
    },
    {
      name: "companies",
      sampleCsv: companiesSampleCsv,
      // These are text columns whose leading zero must survive the parsing:
      // a "02134" zipcode would otherwise be stored as 2134.
      textColumns: ["zipcode", "phone_number", "tax_identifier"],
      processBatch: processCompanies,
      presets: [
        {
          key: "notion-apply",
          label: "Notion Apply (Company database)",
          description:
            "Reads a CSV export of the Notion Company database: Priority level, Funding State and Application source map to the company, and each Deal stage becomes a deal.",
          sampleCsv: notionCompaniesSampleCsv,
          sampleName: "notion_companies_sample.csv",
          processBatch: processNotionCompanies,
        },
      ],
    },
    { name: "deals", sampleCsv: dealsSampleCsv, processBatch: processDeals },
  ];

  return resources.filter(({ name }) => name in definitions);
}
