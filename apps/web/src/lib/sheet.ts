/** Resting positions of the phone event sheet. */
export type Snap = "peek" | "half" | "full";

/** Sheet geometry in px. The classes in `SNAP_CLASS` must describe the same heights. */
const PEEK_PX = 68;
const HALF_RATIO = 0.55;
/** Room kept above a full sheet for the search bar and quick filters. */
export const TOP_BAR_PX = 120;

/** On phones the map ends this far above the bottom, tucked just under the lowered sheet's rounded corners. */
export const MAP_BOTTOM_PX = 64;

export const SNAP_CLASS: Record<Snap, string> = {
  peek: "h-[calc(68px+env(safe-area-inset-bottom))]",
  half: "h-[55%]",
  full: "h-[max(55%,calc(100%-120px-env(safe-area-inset-top)))]",
};

export function snapHeights(containerHeight: number): Record<Snap, number> {
  const half = containerHeight * HALF_RATIO;
  return { peek: PEEK_PX, half, full: Math.max(half, containerHeight - TOP_BAR_PX) };
}

/** A release faster than this (px per ms) counts as a flick. */
const FLICK_SPEED = 0.5;

/** Where the sheet settles when let go at `height`, moving at `speed` px/ms (positive = growing). */
export function settle(height: number, speed: number, heights: Record<Snap, number>): Snap {
  const order: Snap[] = ["peek", "half", "full"];
  if (speed > FLICK_SPEED) return order.find((s) => heights[s] > height) ?? "full";
  if (speed < -FLICK_SPEED) return order.findLast((s) => heights[s] < height) ?? "peek";
  return order.reduce((best, s) => (Math.abs(heights[s] - height) < Math.abs(heights[best] - height) ? s : best));
}

/** Tapping the handle steps through the positions, for people who can't drag. */
export const NEXT_SNAP: Record<Snap, Snap> = { peek: "half", half: "full", full: "peek" };

/**
 * The latitude to centre the map on so that `lat` appears `px` above the middle.
 * Web Mercator, where the world is 256 * 2^zoom px tall.
 */
export function latBelow(lat: number, px: number, zoom: number): number {
  const world = 256 * 2 ** zoom;
  const rad = (lat * Math.PI) / 180;
  const y = 0.5 - Math.log(Math.tan(Math.PI / 4 + rad / 2)) / (2 * Math.PI) + px / world;
  return (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI;
}
