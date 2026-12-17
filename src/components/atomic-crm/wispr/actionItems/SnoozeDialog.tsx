// Snooze (T21): quick picks plus a small month calendar. The item comes back on the chosen day.
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

import { todayIso } from "../shared/dates";

const iso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

const nextMonday = () => {
  const d = new Date();
  d.setDate(d.getDate() + ((8 - d.getDay()) % 7 || 7));
  return iso(d);
};

const QUICK = [
  { label: "Tomorrow", date: () => todayIso(1) },
  { label: "Next Monday", date: nextMonday },
  { label: "Next week", date: () => todayIso(7) },
];

const WEEKDAYS = ["M", "T", "W", "T", "F", "S", "S"];

const MonthGrid = ({ value, onPick }: { value: string | null; onPick: (d: string) => void }) => {
  const today = todayIso();
  const [cursor, setCursor] = useState(() => {
    const d = value ? new Date(`${value}T00:00:00`) : new Date();
    return new Date(d.getFullYear(), d.getMonth(), 1);
  });
  const lead = (cursor.getDay() + 6) % 7;
  const days = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0).getDate();
  const cells = [...Array(lead).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)];
  const shift = (n: number) => setCursor(new Date(cursor.getFullYear(), cursor.getMonth() + n, 1));
  return (
    <div>
      <div className="mb-2 flex items-center justify-between">
        <button type="button" aria-label="Previous month" onClick={() => shift(-1)} className="grid size-9 place-items-center rounded-md text-ink-3 hover:bg-hover hover:text-ink">
          <ChevronLeft className="size-4" />
        </button>
        <span className="text-[13px] font-medium text-ink">
          {cursor.toLocaleDateString("en-GB", { month: "long", year: "numeric" })}
        </span>
        <button type="button" aria-label="Next month" onClick={() => shift(1)} className="grid size-9 place-items-center rounded-md text-ink-3 hover:bg-hover hover:text-ink">
          <ChevronRight className="size-4" />
        </button>
      </div>
      <div className="grid grid-cols-7 gap-1 text-center">
        {WEEKDAYS.map((w, i) => (
          <span key={i} className="eyebrow py-1">{w}</span>
        ))}
        {cells.map((d, i) => {
          if (d == null) return <span key={i} />;
          const date = iso(new Date(cursor.getFullYear(), cursor.getMonth(), d));
          const past = date <= today;
          return (
            <button
              key={i}
              type="button"
              disabled={past}
              aria-label={date}
              onClick={() => onPick(date)}
              className={cn(
                "num grid h-10 place-items-center rounded-md text-[13px] md:h-8",
                value === date ? "bg-ink text-page" : "text-ink hover:bg-hover",
                past && "cursor-not-allowed text-ink-3/40 hover:bg-transparent",
              )}
            >
              {d}
            </button>
          );
        })}
      </div>
    </div>
  );
};

export const SnoozeDialog = ({
  open,
  title,
  onClose,
  onPick,
}: {
  open: boolean;
  title?: string;
  onClose: () => void;
  onPick: (date: string) => void;
}) => (
  <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
    <DialogContent className="gap-4 sm:max-w-sm">
      <DialogHeader>
        <DialogTitle>Snooze until</DialogTitle>
        {title && <p className="line-clamp-2 text-[12.5px] text-ink-3">{title}</p>}
      </DialogHeader>
      <div className="flex flex-wrap gap-2">
        {QUICK.map((q) => (
          <button
            key={q.label}
            type="button"
            onClick={() => onPick(q.date())}
            className="h-11 rounded-full border border-border bg-surface px-3.5 text-[12.5px] font-medium text-ink-2 hover:bg-hover hover:text-ink md:h-8"
          >
            {q.label}
          </button>
        ))}
      </div>
      <MonthGrid value={null} onPick={onPick} />
    </DialogContent>
  </Dialog>
);
