import { Link, useLocation } from "react-router";
import { cn } from "@/lib/utils";

import { useOverdueCount } from "./Sidebar";
import { activeTab, pathMatches, sectionActive, sectionsFor } from "./sections";
import { useWorkspaceMode } from "./useWorkspaceMode";

/** Tab strip at the top of a section's index pages (Home, Meetings, CRM, Review, Team). */
export const SectionTabs = () => {
  const { pathname } = useLocation();
  const mode = useWorkspaceMode();
  const overdue = useOverdueCount();
  const section = sectionsFor(mode).find((s) => sectionActive(s, pathname));
  if (!section || section.tabs.length < 2) return null;
  if (!section.tabs.some((t) => pathMatches(t.index, pathname))) {
    // Scorecards in team mode have no tab, but should still show the strip.
    if (!pathMatches(section.extra ?? [], pathname)) return null;
  }
  return (
    <div
      role="tablist"
      aria-label={section.label}
      className="mb-4 flex gap-1 border-b border-hairline"
    >
      {section.tabs.map((t) => {
        const active = activeTab(section, pathname) === t;
        return (
          <Link
            key={t.to}
            to={t.to}
            role="tab"
            aria-selected={active}
            className={cn(
              "-mb-px inline-flex h-11 items-center gap-1.5 border-b-2 px-3 text-[13px] font-medium no-underline transition-colors md:h-9",
              active
                ? "border-ink text-ink"
                : "border-transparent text-ink-3 hover:text-ink",
            )}
          >
            {t.label}
            {t.badge === "overdue" && overdue > 0 && (
              <span
                className="num rounded-full bg-brand-red-soft px-1.5 text-[11px] font-semibold text-brand-red"
                aria-label={`${overdue} overdue`}
              >
                {overdue}
              </span>
            )}
          </Link>
        );
      })}
    </div>
  );
};
