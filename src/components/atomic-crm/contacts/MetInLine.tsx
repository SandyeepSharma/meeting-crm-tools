// "Met in Rangoli Design Studio feedback calls, 28 Nov +2 more" under a person (T29).
import { cn } from "@/lib/utils";

import { metInLabel } from "../wispr/shared/archive";
import type { Contact } from "../types";

export const MetInLine = ({ contact, className }: { contact: Contact; className?: string }) => {
  const label = metInLabel(contact.met_in);
  if (!label) return null;
  return (
    <div className={cn("truncate text-[12px] text-ink-3", className)} data-testid="met-in" title={label.text}>
      {label.text}
      {label.more > 0 && <span className="ml-1 font-medium text-ink-2">{`+${label.more} more`}</span>}
    </div>
  );
};
