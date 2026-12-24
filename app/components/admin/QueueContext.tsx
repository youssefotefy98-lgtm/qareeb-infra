"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { errorText } from "@/lib/format";
import type { Queue } from "@/lib/admin";

type Ctx = { queue: Queue | null; error: string; reload: () => void };
const QueueCtx = createContext<Ctx>({ queue: null, error: "", reload: () => {} });
export const useQueue = () => useContext(QueueCtx);

/** One copy of the to-do list for the whole panel: the home page, the counters in the menu and the requests board */
export function QueueProvider({ children }: { children: React.ReactNode }) {
  const supabase = supabaseBrowser();
  const [queue, setQueue] = useState<Queue | null>(null);
  const [error, setError] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const reload = useCallback(async () => {
    const { data, error } = await supabase.rpc("admin_queue");
    if (error) setError(errorText(error));
    else { setQueue(data as Queue); setError(""); }
  }, [supabase]);

  useEffect(() => {
    reload();
    // one step often touches several tables, so a burst of changes becomes one refresh
    const soon = () => { if (timer.current) clearTimeout(timer.current); timer.current = setTimeout(reload, 600); };
    const ch = supabase.channel("admin-queue");
    for (const table of ["requests", "offers", "payments", "visits", "visit_events", "bot_handoffs"]) ch.on("postgres_changes", { event: "*", schema: "public", table }, soon);
    ch.subscribe();
    const poll = setInterval(reload, 45000);
    return () => { supabase.removeChannel(ch); clearInterval(poll); if (timer.current) clearTimeout(timer.current); };
  }, [supabase, reload]);

  return <QueueCtx.Provider value={{ queue, error, reload }}>{children}</QueueCtx.Provider>;
}
