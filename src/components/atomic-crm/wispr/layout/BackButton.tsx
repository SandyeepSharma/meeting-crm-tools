// Back control for every inner page (T23): history back, so the list keeps its filters, tab and
// scroll. With no history (a deep link opened in a new tab) it goes to the section's index.
import { ArrowLeft } from "lucide-react";
import { useLocation, useNavigate } from "react-router";

import { activeTab, sectionActive, sectionsFor } from "./sections";
import { useWorkspaceMode } from "./useWorkspaceMode";

/** Inner pages are the ones below a section index: /meetings/12/show, /deals/3/show, /digest/2026-W49. */
export const isInnerPage = (pathname: string) => {
  const parts = pathname.split("/").filter(Boolean);
  return parts.length >= 2 && pathname !== "/meetings/notes";
};

export const BackButton = () => {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const mode = useWorkspaceMode();
  if (!isInnerPage(pathname)) return null;
  // On a phone, contact and company pages bring their own header with a back arrow.
  const ownHeader = /^\/(contacts|companies)\/[^/]+(\/show)?$/.test(pathname);

  const section = sectionsFor(mode).find((s) => sectionActive(s, pathname));
  const fallback = (section && activeTab(section, pathname)?.to) || section?.tabs[0]?.to || "/";
  const hasHistory = (window.history.state?.idx ?? 0) > 0;

  return (
    <button
      type="button"
      onClick={() => (hasHistory ? navigate(-1) : navigate(fallback))}
      className={`mb-3 inline-flex h-9 w-fit items-center gap-1.5 rounded-[8px] pr-2 text-[13px] font-medium text-ink-3 hover:text-ink max-md:h-11 [&_svg]:size-3.5${ownHeader ? " max-md:hidden" : ""}`}
    >
      <ArrowLeft /> Back
    </button>
  );
};
