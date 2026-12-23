"use client";

import { useCallback, useEffect, useRef, useState, type PointerEvent, type MouseEvent } from "react";
import { flushSync } from "react-dom";
import { settle, snapHeights, type Snap } from "@/lib/sheet";

/** Movement (px) before a touch counts as a drag. Small enough to decide before iOS starts scrolling. */
const SLOP = 4;

type Drag = { startY: number; startHeight: number; lastY: number; lastT: number; speed: number; moved: boolean };

/**
 * Drives the phone event sheet. The header drags it directly. The list scrolls as usual, except that
 * pulling down from its top shrinks the sheet, and pushing up from its top grows it until it is full.
 */
export function useSheet(enabled: boolean, startAt: Snap) {
  const [snap, setSnap] = useState<Snap>(startAt);
  const sheetRef = useRef<HTMLElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  /** Set when a drag ends, so the click that follows doesn't press whatever is under the finger. */
  const swallowClick = useRef(false);

  const heights = useCallback(() => snapHeights(sheetRef.current?.parentElement?.clientHeight ?? 0), []);

  const begin = useCallback((y: number, t: number) => {
    const startHeight = sheetRef.current?.getBoundingClientRect().height ?? 0;
    drag.current = { startY: y, startHeight, lastY: y, lastT: t, speed: 0, moved: false };
  }, []);

  const move = useCallback(
    (y: number, t: number) => {
      const d = drag.current;
      const el = sheetRef.current;
      if (!d || !el) return;
      if (!d.moved && Math.abs(y - d.startY) < SLOP) return;
      d.moved = true;
      if (t > d.lastT) d.speed = (d.lastY - y) / (t - d.lastT);
      d.lastY = y;
      d.lastT = t;
      const h = heights();
      const next = Math.min(h.full, Math.max(h.peek, d.startHeight + d.startY - y));
      el.style.transition = "none";
      el.style.height = `${next}px`;
    },
    [heights],
  );

  const end = useCallback(
    (t: number) => {
      const d = drag.current;
      const el = sheetRef.current;
      drag.current = null;
      if (!d?.moved || !el) return false;
      // A pause before letting go means it wasn't a flick.
      const speed = t - d.lastT > 80 ? 0 : d.speed;
      const target = settle(el.getBoundingClientRect().height, speed, heights());
      // Swap the dragged height for the resting class in one go, so CSS animates between them.
      flushSync(() => setSnap(target));
      el.style.removeProperty("transition");
      el.style.removeProperty("height");
      return true;
    },
    [heights],
  );

  // React attaches touchmove as passive, and stopping the list from scrolling needs an active listener.
  useEffect(() => {
    const el = scrollRef.current;
    if (!enabled || !el) return;
    let startX = 0;
    let startY = 0;
    let mode: "undecided" | "scroll" | "drag" = "undecided";

    const onStart = (e: TouchEvent) => {
      const t = e.touches[0]!;
      startX = t.clientX;
      startY = t.clientY;
      mode = e.touches.length > 1 ? "scroll" : "undecided";
    };
    const onMove = (e: TouchEvent) => {
      const t = e.touches[0]!;
      if (mode === "undecided") {
        const dx = t.clientX - startX;
        const dy = t.clientY - startY;
        if (Math.abs(dx) < SLOP && Math.abs(dy) < SLOP) return;
        const wantsSheet = dy > 0 || snap !== "full";
        mode = Math.abs(dy) > Math.abs(dx) && el.scrollTop <= 0 && wantsSheet && e.cancelable ? "drag" : "scroll";
        if (mode === "drag") begin(startY, e.timeStamp);
      }
      if (mode !== "drag") return;
      if (e.cancelable) e.preventDefault();
      move(t.clientY, e.timeStamp);
    };
    const onEnd = (e: TouchEvent) => {
      if (mode === "drag") end(e.timeStamp);
      mode = "undecided";
    };

    el.addEventListener("touchstart", onStart, { passive: true });
    el.addEventListener("touchmove", onMove, { passive: false });
    el.addEventListener("touchend", onEnd);
    el.addEventListener("touchcancel", onEnd);
    return () => {
      el.removeEventListener("touchstart", onStart);
      el.removeEventListener("touchmove", onMove);
      el.removeEventListener("touchend", onEnd);
      el.removeEventListener("touchcancel", onEnd);
    };
  }, [enabled, snap, begin, move, end]);

  /** For the sheet's header, which must also have `touch-action: none`. */
  const headerProps = {
    onPointerDown: (e: PointerEvent) => {
      swallowClick.current = false;
      if (enabled && e.isPrimary && e.button === 0) begin(e.clientY, e.timeStamp);
    },
    onPointerMove: (e: PointerEvent) => {
      if (!drag.current) return;
      move(e.clientY, e.timeStamp);
      if (drag.current.moved && !e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.setPointerCapture(e.pointerId);
      }
    },
    onPointerUp: (e: PointerEvent) => {
      swallowClick.current = end(e.timeStamp);
    },
    onPointerCancel: (e: PointerEvent) => {
      end(e.timeStamp);
    },
    onClickCapture: (e: MouseEvent) => {
      if (!swallowClick.current) return;
      swallowClick.current = false;
      e.stopPropagation();
      e.preventDefault();
    },
  };

  return { snap, setSnap, sheetRef, scrollRef, headerProps };
}
