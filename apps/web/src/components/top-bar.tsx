"use client";

import { CATEGORIES } from "@event-discovery/db/categories";
import { useState, type ReactNode } from "react";
import { activeFilterCount, type DatePreset, type Filters } from "@/lib/filters";
import { CategoryChip, Chip } from "./chip";
import type { PlaceResult } from "./filters-panel";

const QUICK_DATES: { id: DatePreset; label: string }[] = [
  { id: "today", label: "Today" },
  { id: "weekend", label: "This weekend" },
];

/** Phones only: place search, the account button and quick filters, floating over the map. */
export function TopBar({
  filters,
  onChange,
  onOpenFilters,
  onSearchPlace,
  account,
  notice,
}: {
  filters: Filters;
  onChange: (f: Filters) => void;
  onOpenFilters: () => void;
  /** Unset when the map isn't available. */
  onSearchPlace?: (query: string) => Promise<PlaceResult>;
  account: ReactNode;
  notice: string | null;
}) {
  const active = activeFilterCount(filters);
  return (
    <div className="pointer-events-none absolute inset-x-0 top-0 z-20 pt-[calc(0.5rem+env(safe-area-inset-top))] md:hidden">
      <div className="flex items-start gap-2 px-3">
        <SearchField onSearchPlace={onSearchPlace} />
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

function SearchField({ onSearchPlace }: { onSearchPlace?: (q: string) => Promise<PlaceResult> }) {
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<"idle" | "searching" | "notfound">("idle");
  if (!onSearchPlace) {
    return (
      <p className="pointer-events-auto flex h-11 min-w-0 flex-1 items-center rounded-full border bg-white px-4 font-semibold shadow-sm dark:bg-neutral-900">
        Event Discovery
      </p>
    );
  }
  return (
    <form
      role="search"
      className="pointer-events-auto min-w-0 flex-1"
      onSubmit={async (e) => {
        e.preventDefault();
        const input = e.currentTarget.querySelector("input");
        if (!query.trim()) return;
        setStatus("searching");
        const found = await onSearchPlace(query.trim());
        setStatus(found ? "idle" : "notfound");
        if (found) input?.blur(); // puts the keyboard away
      }}
    >
      <input
        type="search"
        enterKeyHint="search"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setStatus("idle");
        }}
        placeholder="Search a place"
        aria-label="Search a city or address"
        className="h-11 w-full rounded-full border bg-white px-4 text-base shadow-sm dark:bg-neutral-900"
      />
      <span role="status" className="block">
        {status !== "idle" && (
          <span className="mt-1 inline-block rounded bg-neutral-900 px-3 py-1.5 text-sm text-white">
            {status === "searching" ? "Searching…" : "Couldn't find that place"}
          </span>
        )}
      </span>
    </form>
  );
}
