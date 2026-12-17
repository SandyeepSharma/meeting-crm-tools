// Thin progress rail with six labelled steps lighting up in sequence (PRD 8.2.1, 7.19).
import { Check } from "lucide-react";
import { cn } from "@/lib/utils";
import type { PipelineStep } from "../types";

export const RAIL_STEPS: { key: string; label: string }[] = [
  { key: "transcript", label: "Transcript" },
  { key: "promises", label: "Promises" },
  { key: "crm", label: "CRM" },
  { key: "recap", label: "Recap" },
  { key: "scorecard", label: "Scorecard" },
  { key: "map", label: "Map" },
];

export const PipelineRail = ({
  steps,
  compact = false,
  className,
}: {
  steps: PipelineStep[] | null | undefined;
  compact?: boolean;
  className?: string;
}) => {
  const byKey = new Map((steps ?? []).map((s) => [s.key, s]));
  return (
    <ol
      className={cn("flex items-center gap-1", className)}
      aria-label="Processing steps"
    >
      {RAIL_STEPS.map((s, i) => {
        const st = byKey.get(s.key as PipelineStep["key"])?.status ?? "pending";
        return (
          <li key={s.key} className="flex min-w-0 flex-1 flex-col gap-1">
            <span
              className={cn(
                "h-1 rounded-full transition-colors duration-300",
                st === "done" && "bg-ink",
                st === "running" && "shimmer bg-accent-ink/40",
                st === "failed" && "bg-brand-red",
                (st === "pending" || st === "skipped") && "bg-hairline",
              )}
              style={{ transitionDelay: `${i * 35}ms` }}
            />
            {!compact && (
              <span
                className={cn(
                  "flex items-center gap-1 truncate text-[10.5px]",
                  st === "done" ? "text-ink-2" : "text-ink-3",
                )}
              >
                {st === "done" && <Check className="size-2.5" />}
                {s.label}
              </span>
            )}
          </li>
        );
      })}
    </ol>
  );
};
