import { useCallback } from "react";
import { useDataProvider, useGetIdentity } from "ra-core";

import { mapSizeToCategory } from "../companies/sizes";
import { useConfigurationContext } from "../root/ConfigurationContext";
import { createEachRow } from "./createEachRow";
import { toConfiguredValue, toIsoDate, toNumber, toText } from "./parseCell";
import type { ImportCell, ProcessImportBatch } from "./types";

/**
 * Creates a company per CSV row. Unknown columns are ignored, missing ones are
 * left empty — except `name`, which the database requires.
 */
export function useCompanyImport(): ProcessImportBatch {
  const { companySectors } = useConfigurationContext();
  const { identity } = useGetIdentity();
  const dataProvider = useDataProvider();

  return useCallback(
    (batch) =>
      createEachRow(
        batch.map((row) =>
          dataProvider.create("companies", {
            data: {
              name: toText(row.name),
              sector: toConfiguredValue(row.sector, companySectors),
              size: sizeOf(row.size),
              linkedin_url: toText(row.linkedin_url),
              website: toText(row.website),
              phone_number: toText(row.phone_number),
              address: toText(row.address),
              zipcode: toText(row.zipcode),
              city: toText(row.city),
              state_abbr: toText(row.state_abbr),
              country: toText(row.country),
              description: toText(row.description),
              revenue: toText(row.revenue),
              tax_identifier: toText(row.tax_identifier),
              priority: priorityOf(row.priority),
              source: sourcesOf(row.source),
              funding_stage: toText(row.funding_stage),
              stage_entered_at: toIsoDate(row.stage_entered_at) ?? new Date().toISOString(),
              custom: customOf(row.custom),
              sales_id: identity?.id,
              created_at: new Date().toISOString(),
            },
          }),
        ),
      ),
    [companySectors, dataProvider, identity?.id],
  );
}

/**
 * `size` is a bucket id, not a headcount, so an arbitrary CSV number is coerced
 * into the nearest bucket the company screens can render.
 */
const sizeOf = (cell: ImportCell) => {
  const size = toNumber(cell);
  return size === undefined ? undefined : mapSizeToCategory(size);
};

const PRIORITIES = ["ideal", "high", "medium", "low"];

/** companies.priority only accepts ideal, high, medium or low. */
export const priorityOf = (cell: ImportCell) => {
  const value = toText(cell)?.toLowerCase();
  return value && PRIORITIES.includes(value) ? value : undefined;
};

/** `source` is a text[]: "referral, event" or "referral;event". */
export const sourcesOf = (cell: ImportCell) => {
  const values = (toText(cell)?.split(/[,;]/) ?? [])
    .map((v) => v.trim().toLowerCase())
    .filter(Boolean);
  return values.length ? values : undefined;
};

/** Template custom fields arrive as one JSON cell. */
export const customOf = (cell: ImportCell): Record<string, unknown> => {
  const value = toText(cell);
  if (!value) return {};
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
};
