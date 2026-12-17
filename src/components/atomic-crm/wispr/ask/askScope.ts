// Scope chips state for Ask and how it maps to the `ask` action scope (PRD 7.12).
import type { Identifier } from "ra-core";

export type Picked = { id: Identifier; label: string };

export type AskScopeState = {
  contact?: Picked;
  company?: Picked;
  folder?: Picked;
  range?: { since?: string; until?: string; label: string };
};

export const scopeIsEmpty = (s: AskScopeState) =>
  !s.contact && !s.company && !s.folder && !s.range;

export const toApiScope = (s: AskScopeState) => ({
  ...(s.contact ? { contact_id: s.contact.id } : {}),
  ...(s.company ? { company_id: s.company.id } : {}),
  ...(s.folder ? { folder_id: s.folder.id } : {}),
  ...(s.range?.since ? { since: s.range.since } : {}),
  ...(s.range?.until ? { until: s.range.until } : {}),
});

