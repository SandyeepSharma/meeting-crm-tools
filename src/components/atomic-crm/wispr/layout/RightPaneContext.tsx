import type { Identifier } from "ra-core";
import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";

export type RightPaneItem =
  | { kind: "contact"; id: Identifier }
  | { kind: "company"; id: Identifier }
  | { kind: "meeting"; id: Identifier }
  | { kind: "custom"; title: string; render: () => ReactNode };

type RightPaneValue = {
  item: RightPaneItem | null;
  open: (item: RightPaneItem) => void;
  openContact: (id: Identifier) => void;
  openCompany: (id: Identifier) => void;
  close: () => void;
};

const RightPaneContext = createContext<RightPaneValue>({
  item: null,
  open: () => {},
  openContact: () => {},
  openCompany: () => {},
  close: () => {},
});

export const RightPaneProvider = ({ children }: { children: ReactNode }) => {
  const [item, setItem] = useState<RightPaneItem | null>(null);
  const open = useCallback((next: RightPaneItem) => setItem(next), []);
  const value = useMemo(
    () => ({
      item,
      open,
      openContact: (id: Identifier) => setItem({ kind: "contact", id }),
      openCompany: (id: Identifier) => setItem({ kind: "company", id }),
      close: () => setItem(null),
    }),
    [item, open],
  );
  return (
    <RightPaneContext.Provider value={value}>
      {children}
    </RightPaneContext.Provider>
  );
};

/** Open a person, company or meeting card in the right pane without leaving the page. */
export const useRightPane = () => useContext(RightPaneContext);
