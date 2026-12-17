// State for the first-time welcome tour. "Dismissed" lives in this browser's localStorage, like "setup finished".
const KEY = "setup.tourDismissed";
export const OPEN_TOUR_EVENT = "open-welcome-tour";

export const tourDismissed = () => typeof window !== "undefined" && window.localStorage.getItem(KEY) === "1";
export const setTourDismissed = (dismissed: boolean) => {
  if (dismissed) window.localStorage.setItem(KEY, "1");
  else window.localStorage.removeItem(KEY);
};
/** Opens the tour on demand (setup banner, Settings). Also clears "dismissed" so it behaves like a first run. */
export const openTour = () => window.dispatchEvent(new Event(OPEN_TOUR_EVENT));

export type TourFacts = {
  setupDone: boolean;
  dismissed: boolean;
  /** configuration.demoData is true, or this is the hosted demo. */
  hasDemoData: boolean;
  /** null while it is still being counted. */
  meetingCount: number | null;
};

/** First time = setup not finished, tour not dismissed, and nothing real here yet (demo data, or no meetings at all). */
export const shouldAutoOpenTour = ({ setupDone, dismissed, hasDemoData, meetingCount }: TourFacts) => {
  if (setupDone || dismissed) return false;
  return hasDemoData || meetingCount === 0;
};
