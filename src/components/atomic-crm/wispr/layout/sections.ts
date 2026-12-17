// Navigation sections and their tabs (T19). Tab URLs are the original routes, so old deep
// links keep working. `index` lists the paths where the tab strip is shown (not detail pages).
import { matchPath } from "react-router";
import {
  Home,
  MessagesSquare,
  Newspaper,
  Users,
  UsersRound,
  Video,
} from "lucide-react";

import type { WorkspaceMode } from "./useWorkspaceMode";

export type SectionTab = {
  label: string;
  to: string;
  /** Path patterns that count as this tab being active (react-router matchPath). */
  match: string[];
  /** Paths where the tab strip is shown. */
  index: string[];
  mode?: WorkspaceMode;
  badge?: "overdue";
};

export type Section = {
  key: string;
  label: string;
  icon: typeof Home;
  tabs: SectionTab[];
  /** Extra patterns that belong to the section without being a visible tab. */
  extra?: string[];
  mode?: WorkspaceMode;
  /** Shown in the phone "More" menu instead of the bar. */
  more?: boolean;
};

export const SECTIONS: Section[] = [
  {
    key: "home",
    label: "Home",
    icon: Home,
    tabs: [
      { label: "Today", to: "/", match: ["/"], index: ["/"] },
      {
        label: "Promises",
        to: "/action-items",
        match: ["/action-items/*"],
        index: ["/action-items"],
        badge: "overdue",
      },
    ],
  },
  {
    key: "meetings",
    label: "Meetings",
    icon: Video,
    tabs: [
      { label: "List", to: "/meetings", match: ["/meetings/*"], index: ["/meetings"] },
      { label: "Calendar", to: "/calendar", match: ["/calendar/*"], index: ["/calendar"] },
      { label: "Notes", to: "/meetings/notes", match: ["/meetings/notes"], index: ["/meetings/notes"] },
      { label: "Private", to: "/private", match: ["/private/*"], index: ["/private"], mode: "solo" },
    ],
  },
  {
    key: "crm",
    label: "CRM",
    icon: Users,
    tabs: [
      { label: "People", to: "/contacts", match: ["/contacts/*"], index: ["/contacts"] },
      { label: "Companies", to: "/companies", match: ["/companies/*"], index: ["/companies"] },
      {
        label: "Deals",
        to: "/deals",
        match: ["/deals/*", "/proposals/*"],
        index: ["/deals"],
      },
      {
        label: "Network",
        to: "/graph",
        match: ["/graph/*"],
        index: ["/graph"],
        mode: "solo",
      },
    ],
  },
  {
    key: "ask",
    label: "Ask",
    icon: MessagesSquare,
    tabs: [{ label: "Ask", to: "/ask", match: ["/ask/*"], index: [] }],
  },
  {
    key: "review",
    label: "Review",
    icon: Newspaper,
    more: true,
    extra: ["/scorecards/*"],
    tabs: [
      { label: "Daily", to: "/brief", match: ["/brief/*"], index: ["/brief"] },
      {
        label: "Weekly",
        to: "/digest",
        match: ["/digest/*"],
        index: ["/digest", "/digest/:week"],
      },
      {
        label: "Scorecard",
        to: "/scorecards",
        match: ["/scorecards/*"],
        index: ["/scorecards"],
      },
    ],
  },
  {
    key: "team",
    label: "Team",
    icon: UsersRound,
    mode: "team",
    more: true,
    tabs: [
      { label: "Members", to: "/team", match: ["/team/*"], index: ["/team"] },
      {
        label: "Network",
        to: "/graph",
        match: ["/graph/*"],
        index: ["/graph"],
        mode: "team",
      },
    ],
  },
];

export const sectionsFor = (mode: WorkspaceMode) =>
  SECTIONS.filter((s) => !s.mode || s.mode === mode).map((s) => ({
    ...s,
    tabs: s.tabs.filter((t) => !t.mode || t.mode === mode),
  }));

export const pathMatches = (patterns: string[], pathname: string) =>
  patterns.some((p) =>
    p === "/" ? pathname === "/" : Boolean(matchPath(p, pathname)),
  );

/** The last matching tab wins, so a specific tab (Notes) beats a broad one (List). */
export const activeTab = (s: Section, pathname: string) =>
  [...s.tabs].reverse().find((t) => pathMatches(t.match, pathname));

export const tabActive = (tab: SectionTab, pathname: string) =>
  pathMatches(tab.match, pathname);

export const sectionActive = (s: Section, pathname: string) =>
  s.tabs.some((t) => tabActive(t, pathname)) ||
  pathMatches(s.extra ?? [], pathname);


/** Sidebar group state: an explicit open/closed choice wins, otherwise the active section is open. */
export const isGroupOpen = (
  stored: Record<string, boolean>,
  key: string,
  active: boolean,
) => stored[key] ?? active;
