"use client";

import { useEffect, useRef, type ReactNode } from "react";

/**
 * Phones only: the filters as a full screen. A modal `<dialog>` gives us the focus trap, Escape
 * and Android's back gesture.
 */
export function FiltersScreen({
  open,
  onClose,
  onClear,
  resultLabel,
  children,
}: {
  open: boolean;
  onClose: () => void;
  onClear: () => void;
  /** The live count, e.g. "Show 7 events". */
  resultLabel: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    if (!open && el.open) el.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      aria-labelledby="filters-title"
      className="m-0 h-dvh max-h-none w-full max-w-none flex-col bg-white text-neutral-900 open:flex dark:bg-neutral-900 dark:text-neutral-100"
    >
      {open && (
        <>
          <div className="flex items-center justify-between border-b px-4 pt-[env(safe-area-inset-top)]">
            <h2 id="filters-title" className="text-lg font-semibold">
              Filters
            </h2>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close filters"
              className="-mr-3 flex h-12 w-12 items-center justify-center text-2xl"
            >
              <span aria-hidden>×</span>
            </button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">{children}</div>
          <div className="flex gap-3 border-t px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
            <button type="button" onClick={onClear} className="min-h-12 flex-1 rounded-xl border font-semibold">
              Clear
            </button>
            <button
              type="button"
              onClick={onClose}
              className="min-h-12 flex-[2] rounded-xl bg-neutral-900 font-semibold text-white dark:bg-neutral-100 dark:text-neutral-900"
            >
              <span aria-live="polite">{resultLabel}</span>
            </button>
          </div>
        </>
      )}
    </dialog>
  );
}
