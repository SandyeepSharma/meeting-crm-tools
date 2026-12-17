// Apply an AI-proposed CRM change once the user accepts it (PRD 7.5.2).
import type { DataProvider, Identifier } from "ra-core";
import type { CrmChangeProposal } from "../types";

const str = (v: unknown) => (v == null ? "" : String(v));

/** Human sentence for a proposal: "Create company Annapurna", "Move deal to Proposal stage". */
export const describeChange = (p: CrmChangeProposal) => {
  if (p.summary) return p.summary;
  const d = p.payload ?? {};
  switch (p.kind) {
    case "create_contact":
      return `Add ${[d.first_name, d.last_name].filter(Boolean).join(" ") || str(d.name)} as a contact`;
    case "update_contact":
      return `Update ${str(d.contact_name) || "contact"}`;
    case "create_company":
      return `Create company ${str(d.name)}`;
    case "create_deal":
      return `Create deal ${str(d.name)}`;
    case "update_contact_status":
      return `Set ${str(d.contact_name) || "contact"} status to ${str(d.status ?? d.to)}`;
    case "move_deal_stage":
      return `Move ${str(d.deal_name) || "deal"} to ${str(d.stage ?? d.to).replace(/-/g, " ")}`;
    case "set_follow_up":
      return `Follow up with ${str(d.contact_name) || "contact"} on ${str(d.date ?? d.next_follow_up)}`;
    case "link_contact_company":
      return `Link ${str(d.contact_name) || "contact"} to ${str(d.company_name) || "company"}`;
    case "add_relationship":
      return `${str(d.from_name) || "You"} ${str(d.kind).replace(/_/g, " ")} ${str(d.to_name)}`;
    case "link_meeting":
      return `Link this meeting to ${str(d.company_name) || "company"}`;
    case "rename_meeting":
      return `Rename this meeting to "${str(d.title)}"`;
    default:
      return p.kind;
  }
};

export const applyCrmChange = async (
  dataProvider: DataProvider,
  p: CrmChangeProposal,
  salesId: Identifier | undefined,
) => {
  const d = p.payload ?? {};
  const now = new Date().toISOString();
  switch (p.kind) {
    case "create_contact": {
      const [first, ...rest] = str(d.name).split(" ");
      await dataProvider.create("contacts", {
        data: {
          first_name: d.first_name ?? first,
          last_name: d.last_name ?? rest.join(" "),
          title: d.title ?? null,
          company_id: d.company_id ?? null,
          email_jsonb: d.email ? [{ email: d.email, type: "Work" }] : [],
          phone_jsonb: [],
          status: d.status ?? "cold",
          first_seen: now,
          last_seen: now,
          tags: [],
          has_newsletter: false,
          sales_id: salesId,
          introduced_by_contact_id: d.introduced_by_contact_id ?? null,
        },
      });
      return;
    }
    case "update_contact":
      await dataProvider.update("contacts", {
        id: d.contact_id,
        data: { [String(d.field)]: d.value },
        previousData: { id: d.contact_id },
      });
      return;
    case "create_company":
      await dataProvider.create("companies", {
        data: {
          name: d.name,
          sector: d.sector ?? null,
          website: d.website ?? null,
          sales_id: salesId,
        },
      });
      return;
    case "create_deal":
      await dataProvider.create("deals", {
        data: {
          name: d.name,
          company_id: d.company_id ?? null,
          contact_ids: d.contact_ids ?? [],
          stage: d.stage ?? "lead",
          amount: d.amount ?? null,
          currency: d.currency ?? null,
          categories: d.category ? [d.category] : (d.categories ?? []),
          description: d.description ?? "",
          index: 0,
          sales_id: salesId,
          created_at: now,
          updated_at: now,
          auto_created: true,
          source_meeting_id: p.meeting_id,
        },
      });
      return;
    case "update_contact_status":
      await dataProvider.update("contacts", {
        id: d.contact_id,
        data: { status: d.status ?? d.to },
        previousData: { id: d.contact_id },
      });
      return;
    case "move_deal_stage":
      await dataProvider.update("deals", {
        id: d.deal_id,
        data: { stage: d.stage ?? d.to, stage_entered_at: now, updated_at: now },
        previousData: { id: d.deal_id },
      });
      return;
    case "set_follow_up":
      await dataProvider.update("contacts", {
        id: d.contact_id,
        data: { next_follow_up: d.date ?? d.next_follow_up },
        previousData: { id: d.contact_id },
      });
      return;
    case "link_contact_company":
      await dataProvider.update("contacts", {
        id: d.contact_id,
        data: { company_id: d.company_id },
        previousData: { id: d.contact_id },
      });
      return;
    case "link_meeting":
      await dataProvider.update("meetings", {
        id: d.meeting_id,
        data: { company_id: d.company_id, ...(d.deal_id ? { deal_id: d.deal_id } : {}) },
        previousData: { id: d.meeting_id },
      });
      return;
    case "rename_meeting":
      await dataProvider.update("meetings", {
        id: d.meeting_id,
        data: { title: d.title },
        previousData: { id: d.meeting_id },
      });
      return;
    case "add_relationship":
      await dataProvider.create("relationships", {
        data: {
          from_contact_id: d.from_contact_id ?? null,
          to_contact_id: d.to_contact_id,
          kind: d.kind ?? "knows",
          strength: d.strength ?? 0.5,
          source_meeting_id: p.meeting_id,
          evidence_quote: d.evidence_quote ?? null,
          created_by: "ai",
        },
      });
      return;
  }
};
