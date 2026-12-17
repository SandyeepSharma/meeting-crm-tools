// Keyboard-first lists (PRD 8.2.8): j/k move, e marks done, s snoozes, enter opens.
// Rows opt in with `data-row-key="<key>"`; the active row gets `data-active="true"`.
import { useEffect, useRef, useState } from "react";

type Handlers = {
  onDone?: (key: string) => void;
  onSnooze?: (key: string) => void;
  onOpen?: (key: string) => void;
};

const isTyping = (el: EventTarget | null) => {
  const node = el as HTMLElement | null;
  if (!node) return false;
  const tag = node.tagName;
  return (
    tag === "INPUT" ||
    tag === "TEXTAREA" ||
    tag === "SELECT" ||
    node.isContentEditable ||
    !!node.closest?.("[role=dialog]")
  );
};

export const useRowKeys = (keys: string[], handlers: Handlers) => {
  const [active, setActive] = useState<string | null>(null);
  const ref = useRef({ keys, handlers, active });
  ref.current = { keys, handlers, active };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || isTyping(e.target)) return;
      if (document.querySelector("[role=dialog]")) return;
      const { keys, handlers, active } = ref.current;
      if (!keys.length) return;
      const idx = active ? keys.indexOf(active) : -1;
      const move = (next: number) => {
        const key = keys[Math.max(0, Math.min(keys.length - 1, next))];
        setActive(key);
        document
          .querySelector(`[data-row-key="${CSS.escape(key)}"]`)
          ?.scrollIntoView({ block: "nearest" });
      };
      switch (e.key) {
        case "j":
        case "ArrowDown":
          if (e.key === "ArrowDown" && idx < 0) return;
          e.preventDefault();
          move(idx + 1);
          break;
        case "k":
        case "ArrowUp":
          if (idx < 0) return;
          e.preventDefault();
          move(idx - 1);
          break;
        case "e":
          if (active && handlers.onDone) {
            e.preventDefault();
            handlers.onDone(active);
          }
          break;
        case "s":
          if (active && handlers.onSnooze) {
            e.preventDefault();
            handlers.onSnooze(active);
          }
          break;
        case "Enter":
          if (active && handlers.onOpen) {
            e.preventDefault();
            handlers.onOpen(active);
          }
          break;
        case "Escape":
          setActive(null);
          break;
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // When the active row disappears (marked done, snoozed), select the row that took its place.
  const lastIdx = useRef(-1);
  const idxNow = active ? keys.indexOf(active) : -1;
  if (idxNow >= 0) lastIdx.current = idxNow;
  useEffect(() => {
    if (active && !keys.includes(active)) {
      setActive(keys.length ? keys[Math.min(lastIdx.current, keys.length - 1)] : null);
    }
  }, [active, keys]);

  return { active, setActive };
};
