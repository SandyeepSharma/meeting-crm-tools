// Toasts new notification rows as they arrive (Supabase Realtime). Skipped in demo mode.
import { useNotify } from "ra-core";
import { useEffect } from "react";

import { getSupabaseClient } from "../../providers/supabase/supabase";
import { isDemoMode } from "../ai/aiClient";
import type { Notification } from "../types";

export const NotificationsListener = () => {
  const notify = useNotify();
  useEffect(() => {
    if (isDemoMode()) return;
    const supabase = getSupabaseClient();
    const channel = supabase
      .channel("wispr-notifications")
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "notifications" },
        (payload) => {
          const n = payload.new as Notification;
          notify(n.body ? `${n.title}. ${n.body}` : n.title, { type: "info" });
        },
      )
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [notify]);
  return null;
};
