// Slim reminder above every page while the database still holds the demo data (configuration.demoData, set by the
// demo loader) and the first-run wizard is not finished or skipped.
import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router";

import { getSupabaseClient } from "../../providers/supabase/supabase";
import { isDemoMode } from "../ai/aiClient";
import { setupDone } from "./setupState";
import { openTour } from "./tourState";

export const SetupBanner = () => {
  const [done, setDone] = useState(setupDone());
  const [hasDemoData, setHasDemoData] = useState(false);
  const { pathname } = useLocation();
  const hosted = isDemoMode() || import.meta.env.VITE_IS_DEMO === "true";
  useEffect(() => {
    const on = () => setDone(setupDone());
    window.addEventListener("setup-done", on);
    return () => window.removeEventListener("setup-done", on);
  }, []);
  useEffect(() => {
    if (hosted || done) return;
    void getSupabaseClient()
      .from("configuration")
      .select("config")
      .eq("id", 1)
      .maybeSingle()
      .then(({ data }) => setHasDemoData(data?.config?.demoData === true));
  }, [hosted, done, pathname]);
  // The hosted showcase is demo data on purpose: no wizard there.
  if (hosted || done || !hasDemoData || pathname === "/setup") return null;
  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-[12px] border border-hairline bg-surface px-4 py-2.5 text-[13px] text-ink-2">
      <span>You are looking at demo data. Connect Claude, Wispr Flow and your calendar to use your own meetings.</span>
      <span className="flex items-center gap-3">
        <button type="button" onClick={openTour} className="font-medium text-accent-ink underline">
          Take the tour
        </button>
        <Link to="/setup" className="font-medium text-accent-ink underline">
          Finish setup
        </Link>
      </span>
    </div>
  );
};
