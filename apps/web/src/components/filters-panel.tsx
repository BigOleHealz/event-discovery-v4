"use client";

import { CATEGORIES } from "@event-discovery/db/categories";
import { TIME_OF_DAY, TIME_OF_DAY_IDS, type TimeOfDay } from "@event-discovery/db/types";
import { useState, type ReactNode } from "react";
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
    <div className="space-y-4 p-4 text-sm">
      <div className="flex items-center justify-between">
        <h2 className="font-semibold">Filters</h2>
        {active > 0 && (
          <button type="button" className="text-xs underline" onClick={() => onChange(DEFAULT_FILTERS)}>
            Clear all ({active})
          </button>
        )}
      </div>

      <Section title="Category">
        <div className="flex flex-wrap gap-1.5">
          {CATEGORIES.map((c) => {
            const on = filters.categories.includes(c.id);
            return (
              <button
                key={c.id}
                type="button"
                aria-pressed={on}
                onClick={() => set("categories", toggle(filters.categories, c.id))}
                className={`flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs ${on ? "border-transparent text-white" : "bg-white text-neutral-800 hover:bg-neutral-50"}`}
                style={on ? { background: c.color } : undefined}
              >
                {!on && <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: c.color }} />}
                {c.name}
              </button>
            );
          })}
        </div>
      </Section>

      <Section title="Date">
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

      <Section title="Time of day">
        <div className="flex flex-wrap gap-1.5">
          {TIME_OF_DAY_IDS.map((t: TimeOfDay) => (
            <Chip key={t} on={filters.times.includes(t)} onClick={() => set("times", toggle(filters.times, t))}>
              {TIME_OF_DAY[t].label} <span className="opacity-70">{hourRange(TIME_OF_DAY[t].start, TIME_OF_DAY[t].end)}</span>
            </Chip>
          ))}
        </div>
      </Section>

      <Section title="Distance">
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
        <p className="mt-2 text-xs text-neutral-600">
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
      <button type="submit" className="rounded border px-2.5 py-1 hover:bg-neutral-100" disabled={status === "searching"}>
        Go
      </button>
      {status === "notfound" && <span className="self-center text-xs text-red-600">Not found</span>}
    </form>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h3 className="mb-1.5 text-xs font-medium uppercase tracking-wide text-neutral-500">{title}</h3>
      {children}
    </section>
  );
}

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={`rounded-full border px-2.5 py-1 text-xs ${on ? "border-neutral-900 bg-neutral-900 text-white" : "bg-white text-neutral-800 hover:bg-neutral-50"}`}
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
