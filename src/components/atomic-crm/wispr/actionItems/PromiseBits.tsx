// Small building blocks for promise rows on Home and Action items.
import type { Identifier } from "ra-core";
import { Check, Loader2 } from "lucide-react";
import type { ComponentType, ReactNode } from "react";
import { cn } from "@/lib/utils";

import { useRightPane } from "../layout/RightPaneContext";
import { Avatarish } from "../shared/ui";

/** Clicking a person anywhere opens the right pane (PRD 7.1). */
export const PersonChip = ({
  contactId,
  name,
  avatar = true,
  className,
}: {
  contactId?: Identifier | null;
  name?: string | null;
  avatar?: boolean;
  className?: string;
}) => {
  const { openContact } = useRightPane();
  if (!name) return null;
  const inner = (
    <>
      {avatar && <Avatarish name={name} size={16} />}
      <span className="truncate">{name}</span>
    </>
  );
  const base = cn(
    "inline-flex max-w-[180px] items-center gap-1.5 rounded-full text-[12px] text-ink-2",
    className,
  );
  if (contactId == null) return <span className={base}>{inner}</span>;
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        openContact(contactId);
      }}
      className={cn(base, "hover:text-ink hover:underline")}
    >
      {inner}
    </button>
  );
};

/** Round completion control (Circleback / Sybill pattern), 44px tap area on phone. */
export const DoneCircle = ({
  done,
  busy,
  onClick,
  label,
}: {
  done?: boolean;
  busy?: boolean;
  onClick: () => void;
  label: string;
}) => (
  <button
    type="button"
    role="checkbox"
    aria-checked={!!done}
    aria-label={label}
    onClick={(e) => {
      e.stopPropagation();
      onClick();
    }}
    className="group/done -m-3 grid size-11 shrink-0 place-items-center md:-m-2 md:size-8"
  >
    <span
      className={cn(
        "grid size-[17px] place-items-center rounded-full border transition-colors",
        done
          ? "border-good bg-good text-page"
          : "border-ink-3/60 text-transparent group-hover/done:border-good group-hover/done:text-good",
      )}
    >
      {busy ? (
        <Loader2 className="size-2.5 animate-spin text-ink-3" />
      ) : (
        <Check className="size-2.5" strokeWidth={3} />
      )}
    </span>
  </button>
);

export const RowButton = ({
  icon: Icon,
  children,
  onClick,
  busy,
  title,
  className,
}: {
  icon?: ComponentType<{ className?: string }>;
  children: ReactNode;
  onClick: () => void;
  busy?: boolean;
  title?: string;
  className?: string;
}) => (
  <button
    type="button"
    title={title}
    disabled={busy}
    onClick={(e) => {
      e.stopPropagation();
      onClick();
    }}
    className={cn(
      "inline-flex h-11 shrink-0 items-center gap-1 rounded-lg border border-border bg-surface px-2.5 text-[12px] font-medium text-ink-2 transition-colors hover:bg-hover hover:text-ink disabled:opacity-50 md:h-7 md:px-2",
      className,
    )}
  >
    {busy ? <Loader2 className="size-3.5 animate-spin" /> : Icon && <Icon className="size-3.5" />}
    {children}
  </button>
);
