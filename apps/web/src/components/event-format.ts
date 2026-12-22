import type { MapEvent } from "@event-discovery/db/types";

export function formatCount(n: number): string {
  return `${n.toLocaleString("en-US")} ${n === 1 ? "event" : "events"}`;
}

export function formatPrice(e: Pick<MapEvent, "priceMin" | "priceMax">): string | null {
  if (e.priceMin == null) return null;
  const min = Number(e.priceMin);
  const max = e.priceMax == null ? min : Number(e.priceMax);
  if (max === 0) return "Free";
  const fmt = (n: number) => `$${n % 1 === 0 ? n.toFixed(0) : n.toFixed(2)}`;
  return min === max ? fmt(min) : `${fmt(min)}–${fmt(max)}`;
}

export function formatWhen(iso: string): string {
  return new Date(iso).toLocaleString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}
