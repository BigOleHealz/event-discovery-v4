"use client";

import { CATEGORIES, categoryName } from "@event-discovery/db/categories";
import { TIME_OF_DAY, TIME_OF_DAY_IDS, type TimeOfDay } from "@event-discovery/db/types";
import { useId, useState, type ReactNode } from "react";
import { activeFilterCount, DATE_PRESETS, DEFAULT_FILTERS, RADIUS_OPTIONS_KM, type Filters } from "@/lib/filters";

export type PlaceResult = { label: string } | null;

export function FiltersPanel({
  filters,
  onChange,
  centerLabel,
  onUseMyLocation,
  onSearchPlace,
}: {
  filters: Filters;
  onChange: (f: Filters) => void;
  /** Describes the point the distance filter is measured from. */
  centerLabel: string;
  onUseMyLocation: () => void;
  /** Geocodes a typed place and moves the search centre. Unset when the map isn't available. */
  onSearchPlace?: (query: string) => Promise<PlaceResult>;
}) {
  const set = <K extends keyof Filters>(key: K, value: Filters[K]) => onChange({ ...filters, [key]: value });
  const toggle = <T extends string>(list: T[], item: T): T[] =>
    list.includes(item) ? list.filter((x) => x !== item) : [...list, item];
  const active = activeFilterCount(filters);

  return (
    <div className="text-sm">
      <div className="flex items-center justify-between px-4 py-3">
        <h2 className="font-semibold">Filters</h2>
        {active > 0 && (
          <button type="button" className="text-xs underline" onClick={() => onChange(DEFAULT_FILTERS)}>
            Clear all ({active})
          </button>
        )}
      </div>

      <Section title="Category" summary={categorySummary(filters)} active={filters.categories.length > 0}>
        <div className="flex flex-wrap gap-1.5">
          {CATEGORIES.map((c) => {
            const on = filters.categories.includes(c.id);
            return (
              <button
                key={c.id}
                type="button"
                aria-pressed={on}
                onClick={() => set("categories", toggle(filters.categories, c.id))}
                className={`flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs ${on ? "border-transparent text-white" : "bg-white text-neutral-800 hover:bg-neutral-50 dark:bg-neutral-900 dark:text-neutral-100 dark:hover:bg-neutral-800"}`}
                style={on ? { background: c.color } : undefined}
              >
                {!on && <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: c.color }} />}
                {c.name}
              </button>
            );
          })}
        </div>
      </Section>

      <Section title="Date" summary={dateSummary(filters)} active={filters.datePreset !== "any"}>
        <div className="flex flex-wrap gap-1.5">
          {DATE_PRESETS.map((p) => (
            <Chip key={p.id} on={filters.datePreset === p.id} onClick={() => set("datePreset", p.id)}>
              {p.label}
            </Chip>
          ))}
        </div>
        {filters.datePreset === "custom" && (
          <div className="mt-2 flex items-center gap-2">
            <label className="flex items-center gap-1 text-xs">
              From
              <input
                type="date"
                value={filters.customFrom}
                max={filters.customTo || undefined}
                onChange={(e) => set("customFrom", e.target.value)}
                className="rounded border px-1.5 py-1"
              />
            </label>
            <label className="flex items-center gap-1 text-xs">
              To
              <input
                type="date"
                value={filters.customTo}
                min={filters.customFrom || undefined}
                onChange={(e) => set("customTo", e.target.value)}
                className="rounded border px-1.5 py-1"
              />
            </label>
          </div>
        )}
      </Section>

      <Section title="Time of day" summary={timeSummary(filters)} active={filters.times.length > 0}>
        <div className="flex flex-wrap gap-1.5">
          {TIME_OF_DAY_IDS.map((t: TimeOfDay) => (
            <Chip key={t} on={filters.times.includes(t)} onClick={() => set("times", toggle(filters.times, t))}>
              {TIME_OF_DAY[t].label} <span className="opacity-70">{hourRange(TIME_OF_DAY[t].start, TIME_OF_DAY[t].end)}</span>
            </Chip>
          ))}
        </div>
      </Section>

      <Section title="Distance" summary={distanceSummary(filters, centerLabel)} active={filters.radiusKm !== null}>
        <div className="flex flex-wrap gap-1.5">
          <Chip on={filters.radiusKm === null} onClick={() => set("radiusKm", null)}>
            Anywhere
          </Chip>
          {RADIUS_OPTIONS_KM.map((km) => (
            <Chip key={km} on={filters.radiusKm === km} onClick={() => set("radiusKm", km)}>
              {km} km
            </Chip>
          ))}
        </div>
        <p className="mt-2 text-xs text-neutral-600 dark:text-neutral-400">
          From: <span data-testid="center-label">{centerLabel}</span>{" "}
          <button type="button" className="underline" onClick={onUseMyLocation}>
            Use my location
          </button>
        </p>
        {onSearchPlace && <PlaceSearch onSearchPlace={onSearchPlace} />}
      </Section>
    </div>
  );
}

function PlaceSearch({ onSearchPlace }: { onSearchPlace: (q: string) => Promise<PlaceResult> }) {
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<"idle" | "searching" | "notfound">("idle");
  return (
    <form
      className="mt-2 flex gap-2"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!query.trim()) return;
        setStatus("searching");
        const found = await onSearchPlace(query.trim());
        setStatus(found ? "idle" : "notfound");
      }}
    >
      <input
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="City or address"
        aria-label="Search a city or address"
        className="min-w-0 flex-1 rounded border px-2 py-1"
      />
      <button type="submit" className="rounded border px-2.5 py-1 hover:bg-neutral-100 dark:hover:bg-neutral-800 dark:hover:bg-neutral-800" disabled={status === "searching"}>
        Go
      </button>
      {status === "notfound" && <span className="self-center text-xs text-red-600 dark:text-red-400">Not found</span>}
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
  return f.radiusKm === null ? "Anywhere" : `${f.radiusKm} km from ${centerLabel}`;
}

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={`rounded-full border px-2.5 py-1 text-xs ${on ? "border-neutral-900 bg-neutral-900 text-white dark:border-neutral-100 dark:bg-neutral-100 dark:text-neutral-900 dark:text-neutral-100" : "bg-white text-neutral-800 hover:bg-neutral-50 dark:bg-neutral-900 dark:text-neutral-100 dark:hover:bg-neutral-800"}`}
    >
      {children}
    </button>
  );
}

function hourRange(start: number, end: number): string {
  const h = (n: number) => {
    const hr = n % 12 === 0 ? 12 : n % 12;
    return `${hr}${n % 24 < 12 ? "a" : "p"}`;
  };
  return `${h(start)}–${h(end)}`;
}
