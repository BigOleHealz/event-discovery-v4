import type { ReactNode } from "react";

/** Finger-sized on phones, compact in the desktop sidebar. */
const SIZE =
  "flex min-h-11 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-4 text-sm md:min-h-0 md:px-2.5 md:py-1 md:text-xs";
const OFF =
  "bg-white text-neutral-800 hover:bg-neutral-50 dark:bg-neutral-900 dark:text-neutral-100 dark:hover:bg-neutral-800";
const ON =
  "border-neutral-900 bg-neutral-900 text-white dark:border-neutral-100 dark:bg-neutral-100 dark:text-neutral-900";

export function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" aria-pressed={on} onClick={onClick} className={`${SIZE} ${on ? ON : OFF}`}>
      {children}
    </button>
  );
}

export function CategoryChip({
  category,
  on,
  onClick,
}: {
  category: { name: string; color: string };
  on: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={`${SIZE} ${on ? "border-transparent text-white" : OFF}`}
      style={on ? { background: category.color } : undefined}
    >
      {!on && <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: category.color }} />}
      {category.name}
    </button>
  );
}
