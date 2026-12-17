// Pieces shared by the client recap page and the web proposal. The header band is the only place
// in the product (besides the Showcase backdrop) where a soft gradient is allowed (PRD 8.1).
import { Loader2 } from "lucide-react";
import type { ReactNode } from "react";
import { PRODUCT_NAME } from "../../../../../product.config.ts";
import { cn } from "@/lib/utils";

const BAND_BG =
  "radial-gradient(900px 320px at 10% 0%, rgb(255 255 255 / 0.9) 0%, transparent 60%), linear-gradient(160deg, #f1f5fc 0%, #e2eaf8 55%, #d4e0f4 100%)";

export const PublicPage = ({
  children,
  lang,
}: {
  children: ReactNode;
  lang?: string | null;
}) => (
  <div lang={lang ?? undefined} className="min-h-dvh bg-page text-ink antialiased">
    {children}
  </div>
);

export const BrandMark = ({ name }: { name: string }) => {
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join("");
  return (
    <span
      aria-hidden
      className="grid size-9 shrink-0 place-items-center rounded-full bg-ink text-[13px] font-semibold text-page"
    >
      {initials || "W"}
    </span>
  );
};

export const BrandBand = ({
  brand,
  eyebrow,
  title,
  children,
  className,
}: {
  brand: string;
  eyebrow?: ReactNode;
  title: ReactNode;
  children?: ReactNode;
  className?: string;
}) => (
  <header
    className={cn("border-b border-hairline", className)}
    style={{ background: BAND_BG }}
  >
    <div className="mx-auto max-w-[680px] px-5 pb-8 pt-[max(20px,env(safe-area-inset-top))] sm:px-8 sm:pb-10 sm:pt-8">
      <div className="flex items-center gap-2.5">
        <BrandMark name={brand} />
        <span className="text-[14px] font-semibold text-ink">{brand}</span>
      </div>
      {eyebrow && <div className="eyebrow mt-8 text-ink-3">{eyebrow}</div>}
      <h1 className="mt-2 text-[28px] font-semibold leading-tight tracking-[-0.02em] text-ink [text-wrap:balance] sm:text-[34px]">
        {title}
      </h1>
      {children}
    </div>
  </header>
);

export const PublicLoading = () => (
  <PublicPage>
    <div className="grid min-h-dvh place-items-center text-ink-3">
      <Loader2 className="size-5 animate-spin" aria-label="Loading" />
    </div>
  </PublicPage>
);

export const PublicMessage = ({
  title,
  body,
}: {
  title: string;
  body: string;
}) => (
  <PublicPage>
    <div className="mx-auto flex min-h-dvh max-w-[440px] flex-col items-center justify-center gap-2 px-6 text-center">
      <div className="section-title text-ink">{title}</div>
      <p className="text-[14px] leading-6 text-ink-3">{body}</p>
    </div>
  </PublicPage>
);

export const MadeWith = () => (
  <footer className="pb-[max(24px,env(safe-area-inset-bottom))] pt-10 text-center text-[12px] text-ink-3">
    Made with <span className="font-semibold text-ink-2">{PRODUCT_NAME}</span>
  </footer>
);

export const PreviewNote = ({ children }: { children: ReactNode }) => (
  <div className="mx-auto mt-4 max-w-[680px] px-5 sm:px-8">
    <div className="rounded-[12px] border border-hairline bg-hover px-4 py-3 text-[13px] text-ink-2">
      {children}
    </div>
  </div>
);

/** "2026-11-28" -> "28 Nov" (copy rules, PRD 8.4). */
export const publicDate = (iso: string | null | undefined) => {
  if (!iso) return "";
  const d = new Date(iso.length === 10 ? `${iso}T12:00:00` : iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
};
