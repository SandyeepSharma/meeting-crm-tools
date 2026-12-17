// Notifications (PRD 11): unread first, mark one or all as read.
import { useGetList, useUpdate, useUpdateMany } from "ra-core";
import { Bell } from "lucide-react";
import { useMemo } from "react";
import { Link } from "react-router";

import type { Notification } from "../types";
import { relativeTime } from "../shared/dates";
import { Card, EmptyState, PageHeader } from "../shared/ui";

export const NotificationsPage = () => {
  const { data, isPending, error, refetch } = useGetList<Notification>("notifications", {
    pagination: { page: 1, perPage: 200 },
    sort: { field: "created_at", order: "DESC" },
  });
  const [update] = useUpdate();
  const [updateMany] = useUpdateMany();

  const items = useMemo(
    () =>
      [...(data ?? [])].sort(
        (a, b) =>
          Number(!!a.read_at) - Number(!!b.read_at) ||
          b.created_at.localeCompare(a.created_at),
      ),
    [data],
  );
  const unread = items.filter((n) => !n.read_at);
  const now = () => new Date().toISOString();

  const markRead = (n: Notification) =>
    update("notifications", { id: n.id, data: { read_at: now() }, previousData: n }, { onSuccess: () => refetch() });
  const markAll = () =>
    updateMany(
      "notifications",
      { ids: unread.map((n) => n.id), data: { read_at: now() } },
      { onSuccess: () => refetch() },
    );

  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader
        title="Notifications"
        subtitle={unread.length ? `${unread.length} unread` : "All caught up"}
        actions={
          <button
            type="button"
            onClick={markAll}
            disabled={!unread.length}
            className="inline-flex h-9 items-center rounded-lg border border-hairline px-3 text-[13px] text-ink hover:bg-hover disabled:opacity-50"
          >
            Mark all read
          </button>
        }
      />
      {error ? (
        <EmptyState title="Could not load notifications" body={String(error.message ?? error)} />
      ) : isPending ? (
        <div className="shimmer h-32 rounded-[14px]" />
      ) : items.length === 0 ? (
        <EmptyState icon={<Bell className="size-5" />} title="Nothing yet" body="New alerts show up here." />
      ) : (
        <Card className="divide-y divide-hairline">
          {items.map((n) => (
            <div key={n.id} className="flex min-h-11 items-start gap-3 px-4 py-3">
              <span
                className={`mt-1.5 size-2 shrink-0 rounded-full ${n.read_at ? "bg-transparent" : "bg-accent-ink"}`}
                aria-label={n.read_at ? "Read" : "Unread"}
              />
              <div className="min-w-0 flex-1">
                {n.link ? (
                  <Link
                    to={n.link}
                    onClick={() => !n.read_at && markRead(n)}
                    className={`text-[13px] hover:underline ${n.read_at ? "text-ink-2" : "font-semibold text-ink"}`}
                  >
                    {n.title}
                  </Link>
                ) : (
                  <div className={`text-[13px] ${n.read_at ? "text-ink-2" : "font-semibold text-ink"}`}>{n.title}</div>
                )}
                {n.body && <div className="mt-0.5 text-[13px] text-ink-3">{n.body}</div>}
                <div className="mt-1 text-[11px] text-ink-3">{relativeTime(n.created_at)}</div>
              </div>
              {!n.read_at && (
                <button type="button" onClick={() => markRead(n)} className="h-8 shrink-0 rounded-md px-2 text-[12px] text-ink-3 hover:bg-hover hover:text-ink">
                  Mark read
                </button>
              )}
            </div>
          ))}
        </Card>
      )}
    </div>
  );
};

NotificationsPage.path = "/notifications";
