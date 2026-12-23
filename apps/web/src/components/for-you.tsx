"use client";

import { CATEGORIES, categoryColor, categoryName } from "@event-discovery/db/categories";
import type { MapEvent, RecommendedEvent } from "@event-discovery/db/types";
import { useEffect, useState } from "react";
import { buildRecommendationQuery, DATE_PRESETS, formatMiles, type Filters, type Point } from "@/lib/filters";
import { ArtistPicker } from "./artist-picker";
import { CategoryChip } from "./chip";
import { formatPrice, formatWhen } from "./event-format";

type Signals = { picked: string[]; rsvps: { categoryId: string; going: number; interested: number }[]; artists: string[] };
type Recs = { hasInterests: boolean; filterMatchesInterests: boolean; events: RecommendedEvent[] };

/** Matches `RECOMMEND_DEFAULT_DAYS` on the server. */
const DEFAULT_WINDOW_LABEL = "next 30 days";

type State =
  | { kind: "loading" }
  | { kind: "signed-out" }
  | { kind: "error"; message: string }
  | { kind: "ready"; signals: Signals; recs: Recs };

/**
 * "For you": the user's interests (editable) and upcoming events near `center`
 * ranked by interest, distance and date, narrowed by the same category, date and
 * time filters as "All events". `refreshKey` changes when an RSVP elsewhere
 * changes what we know about the user. Loads only while `active`.
 */
export function ForYou({
  active,
  filters,
  center,
  radiusKm,
  refreshKey,
  onSelect,
  onEvents,
}: {
  active: boolean;
  filters: Filters;
  center: Point;
  radiusKm: number;
  refreshKey: number;
  onSelect: (e: MapEvent) => void;
  /** Receives the current picks (empty while loading or signed out), for the map. */
  onEvents: (events: MapEvent[]) => void;
}) {
  const [state, setState] = useState<State>({ kind: "loading" });
  const [reload, setReload] = useState(0);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [artistError, setArtistError] = useState<string | null>(null);

  // Everything the picks depend on. The date window is resolved against "now" inside the effect.
  const key = JSON.stringify([filters, center.lat, center.lng, radiusKm, refreshKey, reload]);

  useEffect(() => {
    if (!active) return;
    const ctrl = new AbortController();
    const query = buildRecommendationQuery({
      filters,
      center,
      radiusKm,
      now: new Date(),
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    });
    Promise.all([
      fetch("/api/me/interests", { signal: ctrl.signal }),
      fetch(`/api/recommendations?${query}`, { signal: ctrl.signal }),
    ])
      .then(async ([si, re]) => {
        if (si.status === 401 || re.status === 401) return setState({ kind: "signed-out" });
        if (!si.ok || !re.ok) throw new Error(`Couldn't load picks (${si.ok ? re.status : si.status})`);
        setState({ kind: "ready", signals: (await si.json()) as Signals, recs: (await re.json()) as Recs });
      })
      .catch((e: unknown) => {
        if (!ctrl.signal.aborted) setState({ kind: "error", message: e instanceof Error ? e.message : String(e) });
      });
    return () => ctrl.abort();
    // `key` encodes every input; the objects themselves change identity too often to list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, key]);

  const picks = state.kind === "ready" ? state.recs.events : null;
  useEffect(() => {
    onEvents(picks ?? []);
  }, [picks, onEvents]);

  if (state.kind === "loading") return <p className="px-4 py-3 text-xs text-neutral-600 dark:text-neutral-400">Loading…</p>;
  if (state.kind === "signed-out") {
    return (
      <p className="p-4 text-sm text-neutral-700 dark:text-neutral-300" data-testid="for-you-signed-out">
        Sign in with Google to get events picked for you. Choose a few things you like, and every event you mark
        &ldquo;going&rdquo; sharpens the picks.
      </p>
    );
  }
  if (state.kind === "error") return <p className="px-4 py-3 text-sm text-red-600 dark:text-red-400">{state.message}</p>;

  const { signals, recs } = state;

  async function savePicked(next: string[]) {
    setSaving(true);
    // Optimistic, so the chips respond at once; the reload brings the server's view back.
    setState((s) => (s.kind === "ready" ? { ...s, signals: { ...s.signals, picked: next } } : s));
    try {
      await fetch("/api/me/interests", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ categoryIds: next }),
      });
    } finally {
      setSaving(false);
      setReload((r) => r + 1);
    }
  }

  async function saveArtist(name: string, on: boolean) {
    // Otherwise the first artist would count as "done" and close the picker.
    setEditing(true);
    setArtistError(null);
    setState((s) => {
      if (s.kind !== "ready") return s;
      const others = s.signals.artists.filter((a) => a.toLowerCase() !== name.toLowerCase());
      return { ...s, signals: { ...s.signals, artists: on ? [...others, name] : others } };
    });
    try {
      const res = await fetch("/api/me/artists", {
        method: on ? "POST" : "DELETE",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name }),
      });
      if (!res.ok) setArtistError(((await res.json().catch(() => null)) as { error?: string } | null)?.error ?? "Couldn't save that. Try again.");
    } catch {
      setArtistError("Couldn't save that. Check your connection and try again.");
    } finally {
      setReload((r) => r + 1);
    }
  }

  const showPicker = editing || !recs.hasInterests;
  const learned = signals.rsvps.filter((r) => r.going + r.interested > 0 && !signals.picked.includes(r.categoryId));

  return (
    <div className="text-sm" data-testid="for-you">
      <section className="border-b px-4 py-3">
        <div className="flex items-center justify-between">
          <h2 className="font-semibold">Your interests</h2>
          {recs.hasInterests && (
            <button type="button" className="min-h-11 px-2 text-sm underline max-md:-my-2 md:min-h-0 md:px-0 md:text-xs" onClick={() => setEditing((e) => !e)}>
              {editing ? "Done" : "Edit"}
            </button>
          )}
        </div>
        {!recs.hasInterests && (
          <p className="mt-1 text-xs text-neutral-600 dark:text-neutral-400">
            Pick a few bands or kinds of events you like and we&apos;ll rank what&apos;s on nearby.
          </p>
        )}
        {showPicker ? (
          <>
            <ArtistPicker
              artists={signals.artists}
              error={artistError}
              onAdd={(name) => saveArtist(name, true)}
              onRemove={(name) => saveArtist(name, false)}
            />
            <h3 className="mt-4 font-semibold md:mt-3">Kinds of events you like</h3>
            <div className="mt-2 flex flex-wrap gap-2 md:gap-1.5" aria-busy={saving}>
              {CATEGORIES.map((c) => {
                const on = signals.picked.includes(c.id);
                return (
                  <CategoryChip
                    key={c.id}
                    category={c}
                    on={on}
                    onClick={() => savePicked(on ? signals.picked.filter((x) => x !== c.id) : [...signals.picked, c.id])}
                  />
                );
              })}
            </div>
          </>
        ) : (
          <>
            <p className="mt-1 text-xs text-neutral-700 dark:text-neutral-300">
              {signals.picked.length ? signals.picked.map(categoryName).join(", ") : "No kinds of events picked yet"}
            </p>
            {signals.artists.length ? (
              <p className="mt-1 text-xs text-neutral-700 dark:text-neutral-300">Bands and artists: {signals.artists.join(", ")}</p>
            ) : (
              <button type="button" className="min-h-11 text-sm underline max-md:-mb-2 md:min-h-0 md:text-xs" onClick={() => setEditing(true)}>
                Add bands you like
              </button>
            )}
          </>
        )}
        {learned.length > 0 && (
          <p className="mt-2 text-xs text-neutral-600 dark:text-neutral-400">
            Also from your RSVPs: {learned.map((r) => categoryName(r.categoryId)).join(", ")}
          </p>
        )}
      </section>

      {recs.hasInterests && (
        <>
          <p className="px-4 py-2 text-xs text-neutral-600 dark:text-neutral-400" aria-live="polite">
            {!recs.filterMatchesInterests
              ? "Nothing in your category filter matches your interests. Clear the category filter or add an interest."
              : recs.events.length
                ? `Top ${recs.events.length} within ${formatMiles(radiusKm)}, ${windowLabel(filters)}${signals.artists.length && filters.datePreset === "any" ? ", plus later shows by artists you like" : ""}`
                : `Nothing matches your interests and filters within ${formatMiles(radiusKm)}, ${windowLabel(filters)}. Try widening the filters or adding interests.`}
          </p>
          <ol className="divide-y border-t">
            {recs.events.map((e) => {
              const price = formatPrice(e);
              return (
                <li key={e.id}>
                  <button
                    type="button"
                    onClick={() => onSelect(e)}
                    data-testid="for-you-row"
                    className="block w-full px-4 py-3 text-left hover:bg-neutral-50 dark:hover:bg-neutral-800"
                  >
                    <span className="flex items-start gap-2">
                      <span
                        className="mt-1 inline-block h-3 w-3 shrink-0 rounded-full"
                        style={{ background: categoryColor(e.categoryId) }}
                      />
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-medium">{e.title}</span>
                        <span className="block text-xs text-neutral-600 dark:text-neutral-400">
                          {formatWhen(e.startsAt)}
                          {e.venueName ? ` · ${e.venueName}` : ""}
                          {price ? ` · ${price}` : ""}
                        </span>
                        <span className="mt-0.5 block text-xs text-emerald-700 dark:text-emerald-400">{e.reasons.join(" · ")}</span>
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
        </>
      )}
    </div>
  );
}

function windowLabel(f: Filters): string {
  if (f.datePreset === "any") return DEFAULT_WINDOW_LABEL;
  if (f.datePreset === "custom") return "in your chosen dates";
  return (DATE_PRESETS.find((p) => p.id === f.datePreset)?.label ?? "").toLowerCase();
}
