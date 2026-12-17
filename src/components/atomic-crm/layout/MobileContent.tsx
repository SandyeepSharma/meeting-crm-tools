import { type ReactNode } from "react";

export const MobileContent = ({ children }: { children: ReactNode }) => (
  <main
    className="max-w-screen-xl mx-auto pt-2 px-0 pb-4"
    id="main-content"
  >
    {children}
  </main>
);
