import Papa from "papaparse";
import { describe, expect, it } from "vitest";

import companiesCsv from "./notion_companies_sample.csv?raw";
import peopleCsv from "./notion_people_sample.csv?raw";
import {
  looksLikeNotion,
  mapImportance,
  mapNotionCompany,
  mapNotionPerson,
  parseNotionDate,
  stripNotionLinks,
} from "./notionPreset";
import type { ImportRow } from "./types";

const parse = (csv: string) =>
  Papa.parse<ImportRow>(csv, { header: true, skipEmptyLines: true }).data;

describe("Notion Apply preset", () => {
  it("maps Importance values to low, attention and urgent", () => {
    expect(mapImportance("Chills")).toBe("low");
    expect(mapImportance("Attention")).toBe("attention");
    expect(mapImportance("Urgent")).toBe("urgent");
    expect(mapImportance("1. Urgent")).toBe("urgent");
    expect(mapImportance(undefined)).toBeUndefined();
  });

  it("reads the date formats Notion exports without shifting the day", () => {
    expect(parseNotionDate("November 24, 2026")).toBe("2026-11-24");
    expect(parseNotionDate("Nov 3, 2026 10:30 AM")).toBe("2026-11-03");
    expect(parseNotionDate("2026/12/01")).toBe("2026-12-01");
    expect(parseNotionDate("November 24, 2026 → December 1, 2026")).toBe("2026-11-24");
    expect(parseNotionDate("someday")).toBeUndefined();
  });

  it("keeps relation names and drops the Notion links", () => {
    expect(
      stripNotionLinks("Northwind AI (https://www.notion.so/Northwind-AI-1a2b3c)"),
    ).toEqual(["Northwind AI"]);
  });

  it("maps a People row to contact columns, with Status in custom.outreach_status", () => {
    const [riya] = parse(peopleCsv);
    const row = mapNotionPerson(riya);
    expect(row).toMatchObject({
      first_name: "Riya",
      last_name: "Mehta",
      title: "Head of Growth",
      company: "Northwind AI",
      email_work: "riya@northwind.example",
      importance: "urgent",
      first_contact_date: "2026-11-03",
      last_follow_up: "2026-11-28",
      next_follow_up: "2026-12-10",
      relation_note: "Met at a founder dinner in Bandra",
      note: "Wants a referral to the product team",
    });
    expect(JSON.parse(String(row.custom))).toEqual({
      outreach_status: "In conversation",
      imported_conversations: 5,
    });
  });

  it("leaves missing People values empty", () => {
    const kabir = parse(peopleCsv)[2];
    const row = mapNotionPerson(kabir);
    expect(row.company).toBeNull();
    expect(row.next_follow_up).toBeNull();
    expect(row.importance).toBe("low");
  });

  it("maps a Company row to a company and a deal in its stage", () => {
    const [northwind] = parse(companiesCsv);
    const { company, deal } = mapNotionCompany(northwind);
    expect(company).toMatchObject({
      name: "Northwind AI",
      website: "https://northwind.example",
      priority: "ideal",
      funding_stage: "Series A",
      source: "form,mail",
      stage_entered_at: "2026-11-20",
    });
    expect(JSON.parse(String(company.custom))).toMatchObject({
      urgency: "urgent",
      job_title: "Product",
      ctc: 2400000,
    });
    expect(deal).toEqual({
      name: "Northwind AI: Product",
      stage: "application-sent",
      category: "product",
      amount: 2400000,
      created_at: "2026-11-02",
    });
  });

  it("recognises Notion exports by their headers", () => {
    expect(looksLikeNotion(Object.keys(parse(peopleCsv)[0]))).toBe(true);
    expect(looksLikeNotion(["first_name", "last_name"])).toBe(false);
  });
});
