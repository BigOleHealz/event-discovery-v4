"use client";

import { useSyncExternalStore } from "react";

/** Below Tailwind's `md`, where the map and sheet layout applies. */
const QUERY = "(max-width: 767.98px)";

function subscribe(onChange: () => void) {
  const mq = window.matchMedia(QUERY);
  mq.addEventListener("change", onChange);
  return () => mq.removeEventListener("change", onChange);
}

/** False while server rendering. Use CSS for layout, and this only for behaviour. */
export function useIsPhone(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(QUERY).matches,
    () => false,
  );
}
