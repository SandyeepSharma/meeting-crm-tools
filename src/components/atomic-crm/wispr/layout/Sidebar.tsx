import {
  ChevronDown,
  ChevronsLeft,
  ChevronsRight,
  Wand2,
  Plus,
  Settings,
  Sparkles,
} from "lucide-react";
import { useEffect } from "react";
import { useGetIdentity, useGetList, useGetOne, useStore } from "ra-core";
import { Link, useLocation, useNavigate } from "react-router";
import { ThemeModeToggle } from "@/components/admin/theme-mode-toggle";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

import { useConfigurationContext } from "../../root/ConfigurationContext";
import { SyncPill } from "./SyncPill";
import { todayIso } from "../shared/dates";
import {
  activeTab,
  isGroupOpen,
  sectionActive,
  sectionsFor,
  type Section,
} from "./sections";
import { useOwnerFilter, useWorkspaceMode } from "./useWorkspaceMode";

export const useOverdueCount = () => {
  const owner = useOwnerFilter();
  const { total } = useGetList(
    "tasks",
    {
      pagination: { page: 1, perPage: 1 },
      filter: {
        direction: "i_owe",
        status: "open",
        "due_date@lt": todayIso(),
        ...owner,
      },
    },
    { staleTime: 30_000 },
  );
  return total ?? 0;
};

export const useIsTeamAdmin = () => {
  const { identity } = useGetIdentity();
  // The identity only carries id and name, so read role and administrator from the sale.
  const { data: sale } = useGetOne(
    "sales",
    { id: identity?.id as any },
    { enabled: identity?.id != null, staleTime: 60_000 },
  );
  const who = (sale ?? identity) as any;
  return Boolean(who && (who.administrator || ["owner", "admin"].includes(who.role)));
};

export const Sidebar = () => {
  const [collapsed, setCollapsed] = useStore("wispr.sidebar.collapsed", false);
  const location = useLocation();
  const navigate = useNavigate();
  const overdue = useOverdueCount();
  const mode = useWorkspaceMode();
  const sections = sectionsFor(mode);
  const { title } = useConfigurationContext();
  const isAdmin = useIsTeamAdmin();

  const [openState, setOpenState] = useStore<Record<string, boolean>>(
    "wispr.sidebar.open",
    {},
  );
  const isActive = (section: Section) => sectionActive(section, location.pathname);
  const activeKey = sections.find((x) => isActive(x))?.key;

  // Entering a section opens its group (and remembers it).
  useEffect(() => {
    if (activeKey && openState[activeKey] === undefined) {
      setOpenState({ ...openState, [activeKey]: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeKey]);

  return (
    <aside
      className={cn(
        "hidden shrink-0 flex-col border-r border-hairline bg-sidebar transition-[width] duration-200 md:flex",
        collapsed ? "w-14" : "w-60",
      )}
      aria-label="Main navigation"
    >
      <div className="flex h-14 items-center gap-2 px-3">
        <Link
          to="/"
          className="flex min-w-0 items-center gap-2 rounded-md px-1 py-1 text-ink no-underline"
        >
          <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-ink text-page">
            <Sparkles className="size-4" />
          </span>
          {!collapsed && (
            <span className="truncate text-[15px] font-semibold tracking-tight">
              {title}
            </span>
          )}
        </Link>
      </div>

      <div className="px-3 pb-2">
        <DropdownMenu>
          <DropdownMenuTrigger
            className={cn(
              "flex h-8 w-full items-center gap-2 rounded-lg border border-border bg-surface px-2 text-[13px] font-medium text-ink shadow-soft hover:bg-hover",
              collapsed && "justify-center px-0",
            )}
            aria-label="New"
          >
            <Plus className="size-4" />
            {!collapsed && "New"}
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-56">
            <DropdownMenuItem onClick={() => navigate("/meetings/import")}>
              Import a meeting
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => navigate("/contacts/create")}>
              Person
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => navigate("/companies/create")}>
              Company
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => navigate("/deals/create")}>
              Deal
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => navigate("/action-items?new=1")}>
              Action item
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      <nav className="flex-1 overflow-y-auto px-2 py-1">
        <ul className="flex flex-col gap-0.5">
          {sections.map((item) => {
            const Icon = item.icon;
            const active = isActive(item);
            const to = item.tabs[0].to;
            const expandable = item.tabs.length > 1;
            const open =
              expandable && !collapsed && isGroupOpen(openState, item.key, active);
            const current = activeTab(item, location.pathname);
            const toggle = () =>
              setOpenState({ ...openState, [item.key]: !open });
            const rowBadge = item.key === "home" && overdue > 0 && !open;
            return (
              <li key={item.key}>
                <div className="flex items-center gap-0.5">
                  <Link
                    to={to}
                    title={collapsed ? item.label : undefined}
                    onClick={() => {
                      if (expandable && !open) {
                        setOpenState({ ...openState, [item.key]: true });
                      }
                    }}
                    className={cn(
                      "group flex h-8 min-w-0 flex-1 items-center gap-2.5 rounded-md px-2 text-[13px] font-medium no-underline transition-colors",
                      active
                        ? "bg-sidebar-accent text-ink"
                        : "text-ink-2 hover:bg-hover hover:text-ink",
                      collapsed && "justify-center px-0",
                    )}
                    aria-current={active ? "page" : undefined}
                  >
                    <Icon
                      className={cn(
                        "size-[15px] shrink-0",
                        active ? "text-ink" : "text-ink-3",
                      )}
                    />
                    {!collapsed && <span className="flex-1 truncate">{item.label}</span>}
                    {rowBadge && (
                      <span
                        className={cn(
                          "num rounded-full bg-brand-red-soft px-1.5 text-[11px] font-semibold text-brand-red",
                          collapsed && "absolute ml-6 -mt-5",
                        )}
                        aria-label={`${overdue} overdue`}
                      >
                        {overdue}
                      </span>
                    )}
                  </Link>
                  {expandable && !collapsed && (
                    <button
                      type="button"
                      onClick={toggle}
                      aria-expanded={open}
                      aria-label={`${open ? "Collapse" : "Expand"} ${item.label}`}
                      className="grid size-6 shrink-0 place-items-center rounded-md text-ink-3 hover:bg-hover hover:text-ink"
                    >
                      <ChevronDown
                        className={cn(
                          "size-3.5 transition-transform",
                          !open && "-rotate-90",
                        )}
                      />
                    </button>
                  )}
                </div>
                {open && (
                  <ul className="mb-1 mt-0.5 flex flex-col gap-0.5 pl-6">
                    {item.tabs.map((t) => (
                      <li key={t.to}>
                        <Link
                          to={t.to}
                          aria-current={current === t ? "page" : undefined}
                          className={cn(
                            "flex h-7 items-center gap-2 rounded-md px-2 text-[12.5px] no-underline transition-colors",
                            current === t
                              ? "bg-sidebar-accent font-medium text-ink"
                              : "text-ink-2 hover:bg-hover hover:text-ink",
                          )}
                        >
                          <span className="flex-1 truncate">{t.label}</span>
                          {t.badge === "overdue" && overdue > 0 && (
                            <span
                              className="num rounded-full bg-brand-red-soft px-1.5 text-[11px] font-semibold text-brand-red"
                              aria-label={`${overdue} overdue`}
                            >
                              {overdue}
                            </span>
                          )}
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            );
          })}
        </ul>

      </nav>

      <div className="flex flex-col gap-1 border-t border-hairline p-2">
        {!collapsed && <SyncPill />}
        <div
          className={cn(
            "flex items-center gap-1",
            collapsed ? "flex-col" : "justify-between",
          )}
        >
          {isAdmin && (
            <Link
              to="/builder"
              className="grid size-8 place-items-center rounded-md text-ink-3 hover:bg-hover hover:text-ink"
              aria-label="Change the app"
              title="Change the app"
            >
              <Wand2 className="size-4" />
            </Link>
          )}
          <Link
            to="/settings"
            className="grid size-8 place-items-center rounded-md text-ink-3 hover:bg-hover hover:text-ink"
            aria-label="Settings"
            title="Settings"
          >
            <Settings className="size-4" />
          </Link>
          <ThemeModeToggle />
          <button
            type="button"
            onClick={() => setCollapsed(!collapsed)}
            className="grid size-8 place-items-center rounded-md text-ink-3 hover:bg-hover hover:text-ink"
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          >
            {collapsed ? (
              <ChevronsRight className="size-4" />
            ) : (
              <ChevronsLeft className="size-4" />
            )}
          </button>
        </div>
      </div>
    </aside>
  );
};
