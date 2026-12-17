// Personal (solo) vs team (T19, T21). The Personal/Team switch writes the store flag
// "wispr.workspaceMode" ("solo" or "team") and is the main control. Before the first use the flag
// is "auto": team when more than one active sales user exists.
import { useGetIdentity, useGetList, useStore } from "ra-core";

export type WorkspaceMode = "solo" | "team";

export const useWorkspaceMode = (): WorkspaceMode => {
  const [flag] = useStore<"auto" | "solo" | "team">("wispr.workspaceMode", "auto");
  const { total } = useGetList(
    "sales",
    {
      pagination: { page: 1, perPage: 2 },
      filter: { "disabled@neq": true },
    },
    { staleTime: 60_000, enabled: flag === "auto" },
  );
  if (flag === "team" || flag === "solo") return flag;
  return (total ?? 1) > 1 ? "team" : "solo";
};

/** Mode plus its setter, for the Personal/Team switch. */
export const useWorkspaceSwitch = () => {
  const mode = useWorkspaceMode();
  const [, setFlag] = useStore<"auto" | "solo" | "team">("wispr.workspaceMode", "auto");
  return { mode, setMode: (m: WorkspaceMode) => setFlag(m) };
};

/** Promise filter for the current mode: only mine in Personal, everyone's in Team. */
export const useOwnerFilter = (): Record<string, unknown> => {
  const mode = useWorkspaceMode();
  const { identity } = useGetIdentity();
  return mode === "solo" && identity?.id != null ? { owner_sales_id: identity.id } : {};
};
