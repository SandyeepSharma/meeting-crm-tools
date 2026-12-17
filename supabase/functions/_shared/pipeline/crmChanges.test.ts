import { describe, expect, it, vi } from "vitest";
import type { DataProvider } from "ra-core";
import type { CrmChangeProposal } from "../../../../src/components/atomic-crm/wispr/types";
import { applyCrmChange, describeChange } from "../../../../src/components/atomic-crm/wispr/meetings/crmChanges.ts";

const proposal = (kind: string, payload: Record<string, unknown>) =>
  ({ id: 1, meeting_id: 9, kind, payload, status: "pending" }) as unknown as CrmChangeProposal;

const run = async (p: CrmChangeProposal) => {
  const update = vi.fn().mockResolvedValue({ data: {} });
  await applyCrmChange({ update } as unknown as DataProvider, p, 1);
  return update.mock.calls[0];
};

describe("applyCrmChange stage and status keys", () => {
  it("move_deal_stage accepts payload key `to`", async () => {
    const [resource, args] = await run(proposal("move_deal_stage", { deal_id: 5, to: "proposal-sent" }));
    expect(resource).toBe("deals");
    expect(args.data.stage).toBe("proposal-sent");
  });

  it("move_deal_stage still accepts `stage`", async () => {
    const [, args] = await run(proposal("move_deal_stage", { deal_id: 5, stage: "won" }));
    expect(args.data.stage).toBe("won");
  });

  it("update_contact_status accepts payload key `to` and `status`", async () => {
    const [resource, a] = await run(proposal("update_contact_status", { contact_id: 3, to: "hot" }));
    expect(resource).toBe("contacts");
    expect(a.data.status).toBe("hot");
    const [, b] = await run(proposal("update_contact_status", { contact_id: 3, status: "warm" }));
    expect(b.data.status).toBe("warm");
  });

  it("describes both key shapes", () => {
    expect(describeChange({ ...proposal("move_deal_stage", { deal_name: "Annapurna Bakers", to: "proposal-sent" }), summary: null } as CrmChangeProposal)).toBe(
      "Move Annapurna Bakers to proposal sent",
    );
  });
});
