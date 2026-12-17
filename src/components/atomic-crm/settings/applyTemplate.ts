// Applying an industry template (PRD 12) to the app configuration. Pure, so it is unit tested.
import type { ConfigurationContextValue } from "../root/ConfigurationContext";
import type { LabeledValue } from "../types";
import { defaultWisprSettings } from "../wispr/defaultConfig";
import type { IndustryTemplate } from "../wispr/templates";

const humanise = (value: string) =>
  value.charAt(0).toUpperCase() + value.slice(1).replace(/-/g, " ");

/**
 * Options of the template, plus any value still used by existing records, so applying a
 * template never hides a deal from the board or drops a category from a deal.
 */
const keepInUse = (options: LabeledValue[], inUse: string[]) => {
  const known = new Set(options.map((o) => o.value));
  const extra = [...new Set(inUse)]
    .filter((v) => v && !known.has(v))
    .map((value) => ({ value, label: humanise(value) }));
  return [...options, ...extra];
};

export const buildTemplateConfiguration = (
  current: ConfigurationContextValue,
  template: IndustryTemplate,
  inUse: { stages: string[]; categories: string[] } = { stages: [], categories: [] },
): ConfigurationContextValue => {
  const wispr = { ...defaultWisprSettings, ...current.wispr };
  return {
    ...current,
    dealStages: keepInUse(template.dealStages, inUse.stages),
    dealPipelineStatuses: template.dealPipelineStatuses,
    dealCategories: keepInUse(template.dealCategories, inUse.categories),
    companySectors: template.companySectors,
    wispr: {
      ...wispr,
      industryTemplate: template.key,
      meetingTypes: template.meetingTypes,
      customFields: template.customFields,
      recapTone: template.recapTone,
      // Health templates keep every recap a draft (PRD 12)
      ...(template.defaultPrivate
        ? {
            neverAutoSend: true,
            autoSend: { ...wispr.autoSend, recaps: false, followUps: false },
          }
        : {}),
    },
  };
};

/** The scorecard_rubrics row a template writes. */
export const templateRubric = (template: IndustryTemplate) => ({
  name: `${template.label.split(" /")[0]} default`,
  meeting_types: null,
  criteria: template.rubric,
});
