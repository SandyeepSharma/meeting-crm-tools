import { describe, expect, it } from "vitest";

import { defaultConfiguration } from "../root/defaultConfiguration";
import { getTemplate } from "../wispr/templates";
import { buildTemplateConfiguration, templateRubric } from "./applyTemplate";

describe("buildTemplateConfiguration", () => {
  it("writes the template stages, categories, sectors, meeting types and custom fields", () => {
    const creator = getTemplate("creator");
    const next = buildTemplateConfiguration(defaultConfiguration, creator);
    expect(next.dealStages.map((s) => s.label)).toEqual(creator.dealStages.map((s) => s.label));
    expect(next.dealCategories).toEqual(creator.dealCategories);
    expect(next.companySectors).toEqual(creator.companySectors);
    expect(next.dealPipelineStatuses).toEqual(["paid"]);
    expect(next.wispr?.industryTemplate).toBe("creator");
    expect(next.wispr?.meetingTypes).toEqual(creator.meetingTypes);
    expect(next.wispr?.customFields.map((f) => f.key)).toContain("rate_per_reel");
  });

  it("keeps stages and categories still used by deals", () => {
    const next = buildTemplateConfiguration(defaultConfiguration, getTemplate("sales"), {
      stages: ["proposal-owed", "lead"],
      categories: ["brand-deal"],
    });
    expect(next.dealStages.at(-1)).toEqual({ value: "proposal-owed", label: "Proposal owed" });
    expect(next.dealStages.filter((s) => s.value === "lead")).toHaveLength(1);
    expect(next.dealCategories.at(-1)?.value).toBe("brand-deal");
  });

  it("turns auto-send off for health templates", () => {
    const next = buildTemplateConfiguration(defaultConfiguration, getTemplate("clinic"));
    expect(next.wispr?.neverAutoSend).toBe(true);
    expect(next.wispr?.autoSend.recaps).toBe(false);
  });

  it("names the rubric after the template", () => {
    expect(templateRubric(getTemplate("consultant")).name).toBe("Consultant default");
    expect(templateRubric(getTemplate("real_estate")).criteria).toHaveLength(4);
  });
});
