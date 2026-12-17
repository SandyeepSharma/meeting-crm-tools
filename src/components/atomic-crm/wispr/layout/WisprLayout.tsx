// App shell for every signed-in screen (PRD 7, "Global layout"): left sidebar, top bar,
// optional right pane, phone tab bar, and the Showcase backdrop for recording.
import { Suspense, type ReactNode } from "react";
import { ErrorBoundary } from "react-error-boundary";
import { Notification } from "@/components/admin/notification";
import { Error } from "@/components/admin/error";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

import { DataImportProvider } from "../../dataImport/DataImportProvider";
import { useConfigurationLoader } from "../../root/useConfigurationLoader";
import { RightPaneProvider } from "./RightPaneContext";
import { Sidebar } from "./Sidebar";
import { TopBar } from "./TopBar";
import { RightPane } from "./RightPane";
import { MobileTabBar } from "./MobileTabBar";
import { SectionTabs } from "./SectionTabs";
import { BackButton } from "./BackButton";
import { NotificationsListener } from "../notifications/NotificationsListener";
import { useShowcase, ShowcaseFrame } from "./Showcase";
import { useWakeSnoozed } from "./useWakeSnoozed";
import { SetupBanner } from "../setup/SetupBanner";
import { WelcomeTour } from "../setup/WelcomeTour";

export const WisprLayout = ({ children }: { children: ReactNode }) => {
  useConfigurationLoader();
  useWakeSnoozed();
  const showcase = useShowcase();
  const shell = (
    <div
      className={cn(
        "flex h-dvh w-full overflow-hidden bg-page text-ink",
        showcase && "h-full",
      )}
    >
      <Sidebar />
      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar />
        <div className="flex min-h-0 flex-1">
          <main
            id="main-content"
            className="min-w-0 flex-1 overflow-y-auto px-4 pb-24 pt-4 md:px-8 md:pb-10 md:pt-6"
          >
            <ErrorBoundary FallbackComponent={Error}>
              <Suspense fallback={<Skeleton className="h-12 w-48" />}>
                <SetupBanner />
                <SectionTabs />
                <BackButton />
                {children}
              </Suspense>
            </ErrorBoundary>
          </main>
          <RightPane />
        </div>
      </div>
      <MobileTabBar />
      <WelcomeTour />
    </div>
  );
  return (
    <DataImportProvider>
      <RightPaneProvider>
        {showcase ? <ShowcaseFrame>{shell}</ShowcaseFrame> : shell}
      </RightPaneProvider>
      <Notification />
      <NotificationsListener />
    </DataImportProvider>
  );
};
