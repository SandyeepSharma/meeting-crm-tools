import { X } from "lucide-react";
import { cn } from "@/lib/utils";
import { useIsMobile } from "@/hooks/use-mobile";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";

import { useShowcase } from "./Showcase";
import { useRightPane } from "./RightPaneContext";
import { PersonCard } from "../shared/PersonCard";
import { CompanyCard } from "../shared/CompanyCard";
import { MeetingCard } from "../shared/MeetingCard";

const PaneBody = () => {
  const { item } = useRightPane();
  if (!item) return null;
  if (item.kind === "contact") return <PersonCard contactId={item.id} />;
  if (item.kind === "company") return <CompanyCard companyId={item.id} />;
  if (item.kind === "meeting") return <MeetingCard meetingId={item.id} />;
  return <>{item.render()}</>;
};

/** 360px detail column on desktop, bottom sheet on phone (PRD 7, 7.1). */
export const RightPane = () => {
  const { item, close } = useRightPane();
  const isMobile = useIsMobile();
  const showcase = useShowcase();
  if (isMobile) {
    return (
      <Sheet open={!!item} onOpenChange={(open) => !open && close()}>
        <SheetContent
          side="bottom"
          className="data-[side=bottom]:h-dvh max-h-dvh overflow-y-auto rounded-none pb-[env(safe-area-inset-bottom)]"
        >
          <SheetHeader className="sr-only">
            <SheetTitle>Details</SheetTitle>
          </SheetHeader>
          <PaneBody />
        </SheetContent>
      </Sheet>
    );
  }
  if (!item) return null;
  return (
    <aside
      className={cn(
        "rise-in relative hidden w-[360px] shrink-0 overflow-y-auto border-l border-hairline bg-surface md:block",
        showcase && "bg-surface/70 backdrop-blur-xl",
      )}
      aria-label="Details"
    >
      <button
        type="button"
        onClick={close}
        className="absolute right-3 top-3 z-10 grid size-7 place-items-center rounded-md text-ink-3 hover:bg-hover hover:text-ink"
        aria-label="Close details"
      >
        <X className="size-4" />
      </button>
      <PaneBody />
    </aside>
  );
};
