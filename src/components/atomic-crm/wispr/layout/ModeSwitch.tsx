// Personal / Team switch (T21). Lives in the top bar on every page and at the top of Home.
import { cn } from "@/lib/utils";

import type { WorkspaceMode } from "./useWorkspaceMode";
import { useWorkspaceSwitch } from "./useWorkspaceMode";

const OPTIONS: { key: WorkspaceMode; label: string }[] = [
  { key: "solo", label: "Personal" },
  { key: "team", label: "Team" },
];

export const ModeSwitch = ({ className }: { className?: string }) => {
  const { mode, setMode } = useWorkspaceSwitch();
  return (
    <div
      role="radiogroup"
      aria-label="Workspace"
      className={cn("inline-flex shrink-0 rounded-full border border-border bg-surface p-0.5", className)}
    >
      {OPTIONS.map((o) => (
        <button
          key={o.key}
          type="button"
          role="radio"
          aria-checked={mode === o.key}
          onClick={() => setMode(o.key)}
          className={cn(
            "h-9 rounded-full px-3 text-[12.5px] font-medium transition-colors md:h-7",
            mode === o.key ? "bg-ink text-page" : "text-ink-3 hover:text-ink",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
};
