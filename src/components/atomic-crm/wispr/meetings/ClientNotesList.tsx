// Meetings / Notes tab (T19): every meeting that has client notes, newest first.
import { useQuery } from "@tanstack/react-query";
import { useDataProvider } from "ra-core";
import { FileText } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { Skeleton } from "@/components/ui/skeleton";

import { isDemoMode } from "../ai/aiClient";
import { getSupabaseClient } from "../../providers/supabase/supabase";
import { shortDate } from "../shared/dates";
import { Card, EmptyState, PageHeader } from "../shared/ui";

type NotesRow = {
  id: number;
  title: string;
  started_at: string | null;
  client_notes_pdf?: string | null;
  companies: { name: string } | null;
};

const fetchRows = async (demo: { list: () => Promise<NotesRow[]> } | null): Promise<NotesRow[]> => {
  if (demo) return demo.list();
  const sb = getSupabaseClient();
  const run = (cols: string) =>
    sb
      .from("meetings")
      .select(cols)
      .not("client_summary", "is", null)
      .order("started_at", { ascending: false, nullsFirst: false });
  let res: any = await run("id,title,started_at,client_notes_pdf,companies(name)");
  // The PDF column may not exist yet; retry without it.
  if (res.error) res = await run("id,title,started_at,companies(name)");
  if (res.error) throw res.error;
  return res.data ?? [];
};

const OpenPdf = ({ path }: { path: string }) => {
  const [busy, setBusy] = useState(false);
  const open = async () => {
    setBusy(true);
    const { data } = await getSupabaseClient()
      .storage.from("client-notes")
      .createSignedUrl(path, 300);
    setBusy(false);
    if (data?.signedUrl) window.open(data.signedUrl, "_blank", "noopener");
  };
  return (
    <button
      type="button"
      onClick={open}
      disabled={busy}
      className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-ink px-3 text-[13px] font-medium text-page md:h-8"
    >
      <FileText className="size-3.5" /> Open PDF
    </button>
  );
};

export const ClientNotesList = () => {
  const dataProvider = useDataProvider();
  // The hosted demo has no backend: read from the data provider instead of Supabase.
  const demo = isDemoMode()
    ? {
        list: async (): Promise<NotesRow[]> => {
          const { data } = await dataProvider.getList("meetings", {
            pagination: { page: 1, perPage: 500 },
            sort: { field: "started_at", order: "DESC" },
            filter: {},
          });
          return data
            .filter((m: any) => m.client_summary)
            .map((m: any) => ({
              id: m.id,
              title: m.title,
              started_at: m.started_at,
              client_notes_pdf: null,
              companies: m.company_name ? { name: m.company_name } : null,
            }));
        },
      }
    : null;
  const { data, isPending } = useQuery({ queryKey: ["client-notes-list"], queryFn: () => fetchRows(demo) });
  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="Notes" subtitle="Meetings with notes written for the client." />
      {isPending ? (
        <Skeleton className="h-40 w-full rounded-[14px]" />
      ) : !data?.length ? (
        <EmptyState
          title="No client notes yet"
          body="Use Share with client on a meeting to create them."
        />
      ) : (
        <Card className="divide-y divide-hairline">
          {data.map((r) => (
            <div key={r.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <Link
                  to={`/meetings/${r.id}/show`}
                  className="block truncate text-[14px] font-medium text-ink no-underline"
                >
                  {r.title}
                </Link>
                <div className="text-[12px] text-ink-3">
                  {r.companies?.name ?? "No client"}
                  {r.started_at ? `, ${shortDate(r.started_at)}` : ""}
                </div>
              </div>
              {r.client_notes_pdf ? (
                <OpenPdf path={r.client_notes_pdf} />
              ) : (
                <Link
                  to={`/meetings/${r.id}/show?share=1`}
                  className="inline-flex h-10 items-center rounded-lg border border-border px-3 text-[13px] text-ink-2 no-underline hover:bg-hover md:h-8"
                >
                  Open notes
                </Link>
              )}
            </div>
          ))}
        </Card>
      )}
    </div>
  );
};

ClientNotesList.path = "/meetings/notes";
