// Small calm controls shared by the Calendar and the CRM list screens.
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export const Segmented = <T extends string>({
  value,
  onChange,
  options,
  className,
  size = "md",
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: ReactNode; icon?: ReactNode }[];
  className?: string;
  size?: "sm" | "md";
}) => (
  <div
    role="tablist"
    className={cn(
      "inline-flex items-center gap-0.5 rounded-[10px] border border-hairline bg-hover p-0.5",
      className,
    )}
  >
    {options.map((o) => (
      <button
        key={o.value}
        type="button"
        role="tab"
        aria-selected={value === o.value}
        onClick={() => onChange(o.value)}
        className={cn(
          "inline-flex items-center gap-1.5 rounded-[8px] px-2.5 font-medium text-ink-3 transition-colors hover:text-ink",
          size === "sm" ? "h-7 text-[12px]" : "h-8 text-[13px] max-md:h-11",
          value === o.value && "bg-surface text-ink shadow-soft",
        )}
      >
        {o.icon}
        {o.label}
      </button>
    ))}
  </div>
);

export const FilterSelect = ({
  label,
  value,
  onChange,
  options,
  allLabel,
  className,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
  allLabel: string;
  className?: string;
}) => (
  <label className={cn("inline-flex min-w-0 flex-col gap-1", className)}>
    <span className="sr-only">{label}</span>
    <select
      aria-label={label}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className={cn(
        "h-8 max-w-[200px] rounded-[8px] border border-border bg-surface px-2 pr-7 text-[13px] text-ink outline-none focus-visible:ring-2 focus-visible:ring-accent-ink/30 max-md:h-11 max-md:w-full max-md:max-w-none max-md:text-[16px]",
        value ? "font-medium" : "text-ink-2",
      )}
    >
      <option value="">{allLabel}</option>
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  </label>
);

export const ToggleChip = ({
  active,
  onClick,
  children,
  className,
  quiet = false,
}: {
  active: boolean;
  onClick: () => void;
  children: ReactNode;
  className?: string;
  /** Legend style: stays grey when on, fades when off. */
  quiet?: boolean;
}) => (
  <button
    type="button"
    aria-pressed={active}
    onClick={onClick}
    className={cn(
      "inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-[12px] font-medium transition-colors max-md:h-9",
      quiet
        ? cn(
            "border-border bg-surface text-ink-2 hover:bg-hover",
            !active && "opacity-50 line-through",
          )
        : active
          ? "border-ink bg-ink text-page"
          : "border-border bg-surface text-ink-2 hover:bg-hover",
      className,
    )}
  >
    {children}
  </button>
);
