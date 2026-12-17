import type { Proposal } from "../types";
import { ProposalEdit } from "./ProposalEdit";
import { ProposalList } from "./ProposalList";

export default {
  list: ProposalList,
  edit: ProposalEdit,
  recordRepresentation: (record: Proposal) => record.title ?? "Proposal",
};
