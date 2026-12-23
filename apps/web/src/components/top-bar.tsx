"use client";

import { CATEGORIES } from "@event-discovery/db/categories";
import type { ReactNode } from "react";
import { activeFilterCount, type DatePreset, type Filters } from "@/lib/filters";
import { CategoryChip, Chip } from "./chip";
import type { SearchPlace } from "./filters-panel";
import { SearchBox } from "./search-box";

const QUICK_DATES: { id: DatePreset; label: string }[] = [
  { id: "today", label: "Today" },
  { id: "weekend", label: "This weekend" },
];

/** Phones only: search, the account button and quick filters, floating over the map. */
export function TopBar({
  filters,
  onChange,
  onOpenFilters,
  keywords,
  onSearchEvents,
  onSearchPlace,
  account,
  notice,
  onNotice,
}: {
  filters: Filters;
  onChange: (f: Filters) => void;
  onOpenFilters: () => void;
  keywords: string;
  onSearchEvents: (keywords: string) => void;
  onSearchPlace: SearchPlace;
  account: ReactNode;
  /** One short message, shown under the quick filters so that it never moves them. */
  notice: string | null;
  onNotice: (message: string | null) => void;
}) {
  const active = activeFilterCount(filters);
  return (
    <div className="pointer-events-none absolute inset-x-0 top-0 z-20 pt-[calc(0.5rem+env(safe-area-inset-top))] md:hidden">
      <div className="flex items-start gap-2 px-3">
        <SearchBox keywords={keywords} onSearchEvents={onSearchEvents} onSearchPlace={onSearchPlace} onNotice={onNotice} />
        <div className="pointer-events-auto">{account}</div>
      </div>
      <div
        role="group"
        aria-label="Quick filters"
        className="pointer-events-auto mt-2 flex gap-2 overflow-x-auto overscroll-x-contain px-3 pb-1 [scrollbar-width:none]"
      >
        <button
          type="button"
          onClick={onOpenFilters}
          aria-haspopup="dialog"
          className="flex min-h-11 shrink-0 items-center rounded-full border bg-white px-4 text-sm font-semibold dark:bg-neutral-900"
        >
          Filters{active ? ` (${active})` : ""}
        </button>
        {QUICK_DATES.map((d) => {
          const on = filters.datePreset === d.id;
          return (
            <Chip key={d.id} on={on} onClick={() => onChange({ ...filters, datePreset: on ? "any" : d.id })}>
              {d.label}
            </Chip>
          );
        })}
        {CATEGORIES.map((c) => {
          const on = filters.categories.includes(c.id);
          return (
            <CategoryChip
              key={c.id}
              category={c}
              on={on}
              onClick={() =>
                onChange({
                  ...filters,
                  categories: on ? filters.categories.filter((x) => x !== c.id) : [...filters.categories, c.id],
                })
              }
            />
          );
        })}
      </div>
      <p role="status" className="px-3">
        {notice && (
          <span className="mt-1 inline-block rounded bg-neutral-900 px-3 py-1.5 text-sm text-white">{notice}</span>
        )}
      </p>
    </div>
  );
}
