"use client";

import { CATEGORIES, categoryName } from "@event-discovery/db/categories";
import { TIME_OF_DAY, TIME_OF_DAY_IDS, type TimeOfDay } from "@event-discovery/db/types";
import { createContext, useContext, useId, useState, type ReactNode } from "react";
import {
  activeFilterCount,
  DATE_PRESETS,
  DEFAULT_FILTERS,
  formatMiles,
  milesToKm,
  RADIUS_OPTIONS_MILES,
  type Filters,
} from "@/lib/filters";
import { PLACE_MESSAGES, type PlaceSearchResult } from "@/lib/places";
import { CategoryChip, Chip } from "./chip";

/** Moves the search centre to a typed place, and says how it went. */
export type SearchPlace = (query: string) => Promise<PlaceSearchResult["status"]>;

/** True on the full-screen phone version, where every group is always open. */
const AlwaysOpen = createContext(false);

export function FiltersPanel({
  filters,
  onChange,
  centerLabel,
  onUseMyLocation,
  onSearchPlace,
  fullScreen = false,
}: {
  filters: Filters;
  onChange: (f: Filters) => void;
  /** Describes the point the distance filter is measured from. */
  centerLabel: string;
  onUseMyLocation: () => void;
  onSearchPlace: SearchPlace;
  /** Phone layout: groups always open, and the title and Clear button left to the surrounding screen. */
  fullScreen?: boolean;
}) {
  const set = <K extends keyof Filters>(key: K, value: Filters[K]) => onChange({ ...filters, [key]: value });
  const toggle = <T extends string>(list: T[], item: T): T[] =>
    list.includes(item) ? list.filter((x) => x !== item) : [...list, item];
  const active = activeFilterCount(filters);

  return (
    <AlwaysOpen value={fullScreen}>
      <div className="text-sm">
        {!fullScreen && (
          <div className="flex items-center justify-between px-4 py-3">
            <h2 className="font-semibold">Filters</h2>
            {active > 0 && (
              <button type="button" className="text-xs underline" onClick={() => onChange(DEFAULT_FILTERS)}>
                Clear all ({active})
              </button>
            )}
          </div>
        )}

        <Section title="Category" summary={categorySummary(filters)} active={filters.categories.length > 0}>
          <div className="flex flex-wrap gap-2 md:gap-1.5">
            {CATEGORIES.map((c) => (
              <CategoryChip
                key={c.id}
                category={c}
                on={filters.categories.includes(c.id)}
                onClick={() => set("categories", toggle(filters.categories, c.id))}
              />
            ))}
          </div>
        </Section>

        <Section title="Date" summary={dateSummary(filters)} active={filters.datePreset !== "any"}>
          <div className="flex flex-wrap gap-2 md:gap-1.5">
            {DATE_PRESETS.map((p) => (
              <Chip key={p.id} on={filters.datePreset === p.id} onClick={() => set("datePreset", p.id)}>
                {p.label}
              </Chip>
            ))}
          </div>
          {filters.datePreset === "custom" && (
            <div className="mt-3 flex flex-col gap-2 md:mt-2 md:flex-row md:items-center">
              <label className="flex items-center gap-3 text-sm md:gap-1 md:text-xs">
                From
                <input
                  type="date"
                  value={filters.customFrom}
                  max={filters.customTo || undefined}
                  onChange={(e) => set("customFrom", e.target.value)}
                  className="min-h-11 min-w-0 flex-1 rounded border px-3 text-base md:min-h-0 md:flex-none md:px-1.5 md:py-1 md:text-xs"
                />
              </label>
              <label className="flex items-center gap-3 text-sm md:gap-1 md:text-xs">
                To
                <input
                  type="date"
                  value={filters.customTo}
                  min={filters.customFrom || undefined}
                  onChange={(e) => set("customTo", e.target.value)}
                  className="min-h-11 min-w-0 flex-1 rounded border px-3 text-base md:min-h-0 md:flex-none md:px-1.5 md:py-1 md:text-xs"
                />
              </label>
            </div>
          )}
        </Section>

        <Section title="Time of day" summary={timeSummary(filters)} active={filters.times.length > 0}>
          <div className="flex flex-wrap gap-2 md:gap-1.5">
            {TIME_OF_DAY_IDS.map((t: TimeOfDay) => (
              <Chip key={t} on={filters.times.includes(t)} onClick={() => set("times", toggle(filters.times, t))}>
                {TIME_OF_DAY[t].label} <span className="opacity-70">{hourRange(TIME_OF_DAY[t].start, TIME_OF_DAY[t].end)}</span>
              </Chip>
            ))}
          </div>
        </Section>

        <Section title="Distance" summary={distanceSummary(filters, centerLabel)} active={filters.radiusKm !== null}>
          <div className="flex flex-wrap gap-2 md:gap-1.5">
            <Chip on={filters.radiusKm === null} onClick={() => set("radiusKm", null)}>
              Anywhere
            </Chip>
            {RADIUS_OPTIONS_MILES.map((miles) => {
              const km = milesToKm(miles);
              return (
                <Chip key={miles} on={filters.radiusKm === km} onClick={() => set("radiusKm", km)}>
                  {formatMiles(km)}
                </Chip>
              );
            })}
          </div>
          <p className="mt-2 text-sm text-neutral-600 md:text-xs dark:text-neutral-400">
            From: <span data-testid="center-label">{centerLabel}</span>{" "}
            <button type="button" className="min-h-11 underline md:min-h-0" onClick={onUseMyLocation}>
              Use my location
            </button>
          </p>
          <PlaceSearch onSearchPlace={onSearchPlace} />
        </Section>
      </div>
    </AlwaysOpen>
  );
}

function PlaceSearch({ onSearchPlace }: { onSearchPlace: SearchPlace }) {
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<"searching" | PlaceSearchResult["status"]>("found");
  return (
    <form
      className="mt-2 flex flex-wrap gap-2"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!query.trim()) return;
        setStatus("searching");
        setStatus(await onSearchPlace(query.trim()));
      }}
    >
      <input
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="City or address"
        aria-label="Search a city or address"
        className="min-h-11 min-w-0 flex-1 rounded border px-3 text-base md:min-h-0 md:px-2 md:py-1 md:text-sm"
      />
      <button type="submit" className="min-h-11 min-w-11 rounded border px-2.5 py-1 md:min-h-0 md:min-w-0 hover:bg-neutral-100 dark:hover:bg-neutral-800 dark:hover:bg-neutral-800" disabled={status === "searching"}>
        Go
      </button>
      {status !== "found" && status !== "searching" && (
        <span role="status" className="w-full text-sm text-red-600 md:text-xs dark:text-red-400">
          {PLACE_MESSAGES[status]}
        </span>
      )}
    </form>
  );
}

/** A collapsible filter group. The header always shows what is currently selected. */
function Section({
  title,
  summary,
  active,
  children,
}: {
  title: string;
  summary: string;
  active: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  if (useContext(AlwaysOpen)) {
    return (
      <section className="px-4 py-4">
        <h3 className="mb-3 text-base font-semibold">{title}</h3>
        {children}
      </section>
    );
  }
  return (
    <section className="border-t">
      <h3>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen((o) => !o)}
          className="flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-neutral-50 dark:hover:bg-neutral-800"
        >
          <span className="w-20 shrink-0 text-xs font-medium uppercase tracking-wide text-neutral-500 dark:text-neutral-400">{title}</span>
          <span className={`min-w-0 flex-1 truncate ${active ? "font-medium text-neutral-900 dark:text-neutral-100" : "text-neutral-500 dark:text-neutral-400"}`}>
            {summary}
          </span>
          <span aria-hidden className={`text-xs text-neutral-400 transition-transform ${open ? "rotate-180" : ""}`}>
            ▼
          </span>
        </button>
      </h3>
      <div id={id} hidden={!open} className="px-4 pb-3 pt-1">
        {children}
      </div>
    </section>
  );
}

function categorySummary(f: Filters): string {
  if (f.categories.length === 0) return "All categories";
  if (f.categories.length <= 2) return f.categories.map(categoryName).join(", ");
  return `${f.categories.length} categories`;
}

function dateSummary(f: Filters): string {
  if (f.datePreset === "custom") {
    if (!f.customFrom && !f.customTo) return "Pick dates";
    return `${f.customFrom || "…"} to ${f.customTo || "…"}`;
  }
  return DATE_PRESETS.find((p) => p.id === f.datePreset)?.label ?? "Any time";
}

function timeSummary(f: Filters): string {
  if (f.times.length === 0) return "Any time of day";
  return f.times.map((t) => TIME_OF_DAY[t].label).join(", ");
}

function distanceSummary(f: Filters, centerLabel: string): string {
  return f.radiusKm === null ? "Anywhere" : `${formatMiles(f.radiusKm)} from ${centerLabel}`;
}

function hourRange(start: number, end: number): string {
  const h = (n: number) => {
    const hr = n % 12 === 0 ? 12 : n % 12;
    return `${hr}${n % 24 < 12 ? "a" : "p"}`;
  };
  return `${h(start)}–${h(end)}`;
}
