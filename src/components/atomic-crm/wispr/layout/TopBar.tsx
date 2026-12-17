import { Bell } from "lucide-react";
import { CanAccess, useGetList } from "ra-core";
import { Link, useLocation } from "react-router";
import { UserMenu } from "@/components/admin/user-menu";
import { cn } from "@/lib/utils";

import { GlobalSearchButton } from "../../search/GlobalSearchButton";
import {
  ImportFromJsonMenuItem,
  ProfileMenu,
  SettingsMenu,
  UsersMenu,
} from "../../layout/Header";
import { sectionActive, sectionsFor } from "./sections";
import { useWorkspaceMode } from "./useWorkspaceMode";
import { ModeSwitch } from "./ModeSwitch";
import { useShowcase } from "./Showcase";

const titleFor = (pathname: string, mode: "solo" | "team") => {
  const section = sectionsFor(mode).find((s) => sectionActive(s, pathname));
  if (section) {
    return section.label;
  }
  if (pathname.startsWith("/settings")) return "Settings";
  if (pathname.startsWith("/profile")) return "Profile";
  if (pathname.startsWith("/sales")) return "Users";
  return "";
};

export const NotificationsBell = () => {
  const { total } = useGetList(
    "notifications",
    {
      pagination: { page: 1, perPage: 1 },
      filter: { "read_at@is": null },
    },
    { refetchInterval: 30000 },
  );
  return (
    <Link
      to="/notifications"
      className="relative grid size-8 place-items-center rounded-md text-ink-3 hover:bg-hover hover:text-ink"
      aria-label={total ? `${total} unread notifications` : "Notifications"}
    >
      <Bell className="size-4" />
      {total ? (
        <span className="absolute right-1.5 top-1.5 size-1.5 rounded-full bg-brand-red" />
      ) : null}
    </Link>
  );
};

export const TopBar = () => {
  const location = useLocation();
  const mode = useWorkspaceMode();
  const title = titleFor(location.pathname, mode);
  const showcase = useShowcase();
  return (
    <header
      className={cn(
        "flex h-14 shrink-0 items-center gap-3 border-b border-hairline bg-page/90 px-4 backdrop-blur md:px-6",
      )}
    >
      <div className="min-w-0 flex-1 truncate text-[13px] font-medium text-ink-3">
        {title}
      </div>
      <ModeSwitch />
      <GlobalSearchButton />
      <NotificationsBell />
      {!showcase && (
        <UserMenu>
          <ProfileMenu />
          <CanAccess resource="sales" action="list">
            <UsersMenu />
          </CanAccess>
          <CanAccess resource="configuration" action="edit">
            <SettingsMenu />
          </CanAccess>
          <ImportFromJsonMenuItem />
        </UserMenu>
      )}
    </header>
  );
};
