import { MoreHorizontal } from "lucide-react";
import { Link, useLocation } from "react-router";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

import { sectionActive, sectionsFor } from "./sections";
import { useOverdueCount } from "./Sidebar";
import { useWorkspaceMode } from "./useWorkspaceMode";

/** Phone bottom tab bar: Home, Meetings, CRM, Ask, More (Review, Team, Settings). */
export const MobileTabBar = () => {
  const location = useLocation();
  const overdue = useOverdueCount();
  const sections = sectionsFor(useWorkspaceMode());
  const tabs = sections.filter((s) => !s.more);
  const more = sections.filter((s) => s.more);
  const moreActive = more.some((s) => sectionActive(s, location.pathname));
  return (
    <nav
      className="fixed inset-x-0 bottom-0 z-40 flex border-t border-hairline bg-page/95 backdrop-blur md:hidden"
      style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
      aria-label="Main navigation"
    >
      {tabs.map((s) => (
        <Link
          key={s.key}
          to={s.tabs[0].to}
          className={cn(
            "relative flex h-14 flex-1 flex-col items-center justify-center gap-0.5 text-[10.5px] font-medium no-underline",
            sectionActive(s, location.pathname) ? "text-ink" : "text-ink-3",
          )}
        >
          <s.icon className="size-5" />
          {s.label}
          {s.key === "home" && overdue > 0 && (
            <span className="num absolute right-[22%] top-1.5 rounded-full bg-brand-red px-1 text-[10px] font-semibold text-white">
              {overdue}
            </span>
          )}
        </Link>
      ))}
      <DropdownMenu>
        <DropdownMenuTrigger
          className={cn(
            "flex h-14 flex-1 flex-col items-center justify-center gap-0.5 text-[10.5px] font-medium",
            moreActive ? "text-ink" : "text-ink-3",
          )}
        >
          <MoreHorizontal className="size-5" />
          More
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-56">
          {more.map((s) => (
            <DropdownMenuItem key={s.key} render={<Link to={s.tabs[0].to} />}>
              <s.icon className="size-4" />
              {s.label}
            </DropdownMenuItem>
          ))}
          <DropdownMenuItem render={<Link to="/settings" />}>
            Settings
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </nav>
  );
};
