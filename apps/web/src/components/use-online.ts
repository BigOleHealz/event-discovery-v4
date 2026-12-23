"use client";

import { useEffect } from "react";

/** Calls `onOnline` when the connection comes back. Pass null while there is nothing to redo. */
export function useOnline(onOnline: (() => void) | null) {
  useEffect(() => {
    if (!onOnline) return;
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  }, [onOnline]);
}
