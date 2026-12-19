"use client";

import {
  AdvancedMarker,
  APIProvider,
  Map,
  useMap,
  useMapsLibrary,
  type MapEvent as GoogleMapEvent,
} from "@vis.gl/react-google-maps";
import { CATEGORIES } from "@event-discovery/db/categories";
import type { BBox, MapEvent } from "@event-discovery/db/types";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { bboxAround, buildEventQuery, DEFAULT_FILTERS, activeFilterCount, type Filters, type Point } from "@/lib/filters";
import { groupByLocation, type VenueGroup } from "@/lib/venue-groups";
import { ClusteredEventMarkers } from "./clustered-markers";
import { EventDetail } from "./event-detail";
import { EventList } from "./event-list";
import { FiltersPanel, type PlaceResult } from "./filters-panel";
import { ForYou } from "./for-you";
import { FOR_YOU_RADIUS_KM } from "@/lib/personal";

/** Philadelphia City Hall: used until the browser shares a location. */
export const DEFAULT_CENTER: Point = { lat: 39.9526, lng: -75.1652 };
const DEFAULT_ZOOM = 13;
/** Without a map there are no bounds, so list events this far around the centre. */
const LIST_ONLY_RADIUS_KM = 15;

const API_KEY = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY ?? "";
const MAP_ID = process.env.NEXT_PUBLIC_GOOGLE_MAPS_MAP_ID || "DEMO_MAP_ID";

type Geocode = (query: string) => Promise<(PlaceResult & { point: Point }) | null>;

export function EventMap() {
  if (!API_KEY) return <Discovery mapEnabled={false} />;
  return (
    <APIProvider apiKey={API_KEY}>
      <MapDiscovery />
    </APIProvider>
  );
}

/** Adds place search (Geocoding) on top of the Maps API, then renders the discovery UI. */
function MapDiscovery() {
  const geocoding = useMapsLibrary("geocoding");
  const geocode = useMemo<Geocode | undefined>(() => {
    if (!geocoding) return undefined;
    const geocoder = new geocoding.Geocoder();
    return async (query) => {
      try {
        const { results } = await geocoder.geocode({ address: query });
        const top = results[0];
        if (!top) return null;
        return { label: top.formatted_address, point: { lat: top.geometry.location.lat(), lng: top.geometry.location.lng() } };
      } catch {
        return null;
      }
    };
  }, [geocoding]);
  return <Discovery mapEnabled geocode={geocode} />;
}

type Center = { point: Point; label: string; /** Bumps whenever the map should move to `point`. */ moveId: number };

function Discovery({ mapEnabled, geocode }: { mapEnabled: boolean; geocode?: Geocode }) {
  const [filters, setFilters] = useState<Filters>(DEFAULT_FILTERS);
  const [center, setCenter] = useState<Center>({ point: DEFAULT_CENTER, label: "Philadelphia (default)", moveId: 0 });
  const [bounds, setBounds] = useState<BBox | null>(null);
  const [selected, setSelected] = useState<MapEvent | null>(null);
  /** Set when a multi-event venue pin is clicked: the list then shows only that venue's events. */
  const [venueKey, setVenueKey] = useState<string | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [tab, setTab] = useState<"all" | "for-you">("all");
  /** Bumped after an RSVP so "For you" re-ranks with the new signal. */
  const [rsvpVersion, setRsvpVersion] = useState(0);

  const locateUser = useCallback(() => {
    if (!("geolocation" in navigator)) return;
    navigator.geolocation.getCurrentPosition(
      (pos) =>
        setCenter((c) => ({
          point: { lat: pos.coords.latitude, lng: pos.coords.longitude },
          label: "your location",
          moveId: c.moveId + 1,
        })),
      () => {
        // Denied or unavailable: stay where we are.
      },
      { enableHighAccuracy: false, timeout: 8000, maximumAge: 600_000 },
    );
  }, []);

  // Ask once on load. If the user declines, the default centre stays.
  useEffect(() => {
    locateUser();
  }, [locateUser]);

  const searchPlace = useMemo(() => {
    if (!geocode) return undefined;
    return async (query: string): Promise<PlaceResult> => {
      const found = await geocode(query);
      if (!found) return null;
      setCenter((c) => ({ point: found.point, label: found.label, moveId: c.moveId + 1 }));
      return { label: found.label };
    };
  }, [geocode]);

  // List-only mode has no map to report bounds, so use a box around the centre.
  const queryBounds = mapEnabled
    ? bounds
    : bboxAround(center.point, filters.radiusKm ?? LIST_ONLY_RADIUS_KM);
  const { events, loading, error } = useEvents(queryBounds, filters, center.point);

  // Drop the selection if filters or panning remove it from the results. "For you" picks
  // come from their own search, so they stay selected even when off the visible map.
  const selectedStillVisible = selected && (tab === "for-you" || events.some((e) => e.id === selected.id));
  const detail = selectedStillVisible ? selected : null;

  /** "For you" picks, reported by the panel so the map can show just them. */
  const [forYouEvents, setForYouEvents] = useState<MapEvent[]>([]);
  const mapEvents = tab === "for-you" ? forYouEvents : events;
  const groups = useMemo(() => groupByLocation(mapEvents), [mapEvents]);
  const venue = venueKey ? (groups.find((g) => g.key === venueKey) ?? null) : null;

  const selectEvent = useCallback((e: MapEvent) => setSelected(e), []);
  /** A pin click opens either that single event or the venue's event list. */
  const selectEventFromPin = useCallback((e: MapEvent) => {
    setVenueKey(null);
    setSelected(e);
  }, []);
  const selectVenue = useCallback((g: VenueGroup) => {
    setSelected(null);
    setVenueKey(g.key);
  }, []);

  const activeCount = activeFilterCount(filters);

  return (
    <div className="flex h-full min-h-0 flex-col md:flex-row">
      <aside className="order-2 flex h-[48%] min-h-0 shrink-0 flex-col border-t bg-white dark:bg-neutral-900 md:order-1 md:h-full md:w-96 md:border-r md:border-t-0">
        {!detail && (
          <>
            <div role="tablist" aria-label="Event views" className="flex border-b text-sm">
              {(
                [
                  ["all", "All events"],
                  ["for-you", "For you"],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={tab === id}
                  onClick={() => {
                    setTab(id);
                    setVenueKey(null);
                  }}
                  className={`flex-1 border-b-2 px-4 py-2 font-medium ${tab === id ? "border-neutral-900 dark:border-neutral-100" : "border-transparent text-neutral-500 hover:text-neutral-800 dark:text-neutral-400 dark:hover:text-neutral-200"}`}
                >
                  {label}
                </button>
              ))}
            </div>
            <button
              type="button"
              className="flex items-center justify-between border-b px-4 py-2 text-sm font-medium md:hidden"
              aria-expanded={filtersOpen}
              onClick={() => setFiltersOpen((o) => !o)}
            >
              <span>Filters{activeCount ? ` (${activeCount})` : ""}</span>
              <span aria-hidden>{filtersOpen ? "▲" : "▼"}</span>
            </button>
          </>
        )}
        <div className="min-h-0 flex-1 overflow-y-auto">
          {detail ? (
            <EventDetail
              event={detail}
              onBack={() => setSelected(null)}
              onRsvpChange={() => setRsvpVersion((v) => v + 1)}
            />
          ) : null}
          {/* Kept mounted behind the detail panel so scroll position and "For you" state survive. */}
          <div hidden={Boolean(detail)}>
            <div className={`${filtersOpen ? "block" : "hidden"} border-b md:block`}>
              <FiltersPanel
                filters={filters}
                onChange={setFilters}
                centerLabel={center.label}
                onUseMyLocation={locateUser}
                onSearchPlace={searchPlace}
              />
            </div>
            {venue && (
              <>
                <div className="flex items-center justify-between gap-2 border-b bg-neutral-50 px-4 py-2 text-xs dark:bg-neutral-800">
                  <span className="min-w-0 truncate">
                    <strong>{venue.venueName ?? "This venue"}</strong>: {venue.events.length} events
                  </span>
                  <button type="button" className="shrink-0 underline" onClick={() => setVenueKey(null)}>
                    Show all
                  </button>
                </div>
                <EventList events={venue.events} loading={false} error={null} selectedId={null} onSelect={selectEvent} />
              </>
            )}
            <div hidden={Boolean(venue) || tab !== "for-you"}>
              <ForYou
                active={tab === "for-you"}
                filters={filters}
                center={center.point}
                radiusKm={filters.radiusKm ?? FOR_YOU_RADIUS_KM}
                refreshKey={rsvpVersion}
                onSelect={selectEvent}
                onEvents={setForYouEvents}
              />
            </div>
            {!venue && tab === "all" && (
              <EventList events={events} loading={loading} error={error} selectedId={null} onSelect={selectEvent} />
            )}
          </div>
        </div>
      </aside>

      <div className="relative order-1 min-h-0 flex-1 md:order-2">
        {mapEnabled ? (
          <MapView
            groups={groups}
            selectedId={detail?.id ?? null}
            selectedVenueKey={venue?.key ?? null}
            onSelectEvent={selectEventFromPin}
            onSelectVenue={selectVenue}
            center={center}
            radiusKm={filters.radiusKm}
            onBounds={setBounds}
          />
        ) : (
          <NoKeyNotice />
        )}
      </div>
    </div>
  );
}

/** Loads events for the current bounds and filters, cancelling any request still in flight. */
function useEvents(bounds: BBox | null, filters: Filters, center: Point) {
  const [result, setResult] = useState<{ key: string; events: MapEvent[]; error: string | null }>({
    key: "",
    events: [],
    error: null,
  });
  // The centre only matters to the query when a distance filter is on.
  const nearLat = filters.radiusKm === null ? null : center.lat;
  const nearLng = filters.radiusKm === null ? null : center.lng;
  const key = bounds ? JSON.stringify([bounds, filters, nearLat, nearLng]) : "";

  useEffect(() => {
    if (!bounds) return;
    const ctrl = new AbortController();
    const query = buildEventQuery({
      bbox: bounds,
      filters,
      center: { lat: nearLat ?? 0, lng: nearLng ?? 0 },
      now: new Date(),
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    });
    fetch(`/api/events?${query}`, { signal: ctrl.signal })
      .then(async (res) => {
        if (!res.ok) throw new Error(`Event search failed (${res.status})`);
        return ((await res.json()) as { events: MapEvent[] }).events;
      })
      .then((events) => setResult({ key, events, error: null }))
      .catch((e: unknown) => {
        if (ctrl.signal.aborted) return;
        setResult((r) => ({ ...r, key, error: e instanceof Error ? e.message : String(e) }));
      });
    return () => ctrl.abort();
    // `key` encodes every input; the objects themselves change identity too often to list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return { events: result.events, loading: key !== result.key, error: result.error };
}

function MapView({
  groups,
  selectedId,
  selectedVenueKey,
  onSelectEvent,
  onSelectVenue,
  center,
  radiusKm,
  onBounds,
}: {
  groups: VenueGroup[];
  selectedId: string | null;
  selectedVenueKey: string | null;
  onSelectEvent: (e: MapEvent) => void;
  onSelectVenue: (g: VenueGroup) => void;
  center: Center;
  radiusKm: number | null;
  onBounds: (b: BBox) => void;
}) {
  const onIdle = useCallback(
    (ev: GoogleMapEvent) => {
      const b = ev.map.getBounds();
      if (!b) return;
      const sw = b.getSouthWest();
      const ne = b.getNorthEast();
      onBounds([sw.lng(), sw.lat(), ne.lng(), ne.lat()]);
    },
    [onBounds],
  );

  // Pan to whichever pin is active: the selected event's spot, else the chosen venue's.
  const active =
    groups.find((g) => selectedId !== null && g.events.some((e) => e.id === selectedId)) ??
    groups.find((g) => g.key === selectedVenueKey);

  return (
    <>
      <Map
        defaultCenter={DEFAULT_CENTER}
        defaultZoom={DEFAULT_ZOOM}
        mapId={MAP_ID}
        gestureHandling="greedy"
        onIdle={onIdle}
        className="h-full w-full"
      >
        <MapController center={center} radiusKm={radiusKm} focusLat={active?.lat ?? null} focusLng={active?.lng ?? null} />
        <AdvancedMarker position={center.point} title="Search centre" zIndex={1}>
          <span className="block h-4 w-4 rounded-full border-2 border-white bg-blue-600 shadow" />
        </AdvancedMarker>
        <ClusteredEventMarkers
          groups={groups}
          selectedId={selectedId}
          selectedVenueKey={selectedVenueKey}
          onSelectEvent={onSelectEvent}
          onSelectVenue={onSelectVenue}
        />
      </Map>
      <Legend />
    </>
  );
}

/** Imperative map work: move to a new centre, show the search radius, pan to the selected event. */
function MapController({
  center,
  radiusKm,
  focusLat,
  focusLng,
}: {
  center: Center;
  radiusKm: number | null;
  /** When set, the map pans here (the active event or venue). */
  focusLat: number | null;
  focusLng: number | null;
}) {
  const map = useMap();
  const circleRef = useRef<google.maps.Circle | null>(null);

  // Move to a new centre only when asked (geolocation, place search), not on every render.
  const lastMove = useRef(0);
  useEffect(() => {
    if (!map || center.moveId === lastMove.current) return;
    lastMove.current = center.moveId;
    map.panTo(center.point);
  }, [map, center]);

  // Draw the search radius, and fit the view to it when it changes.
  useEffect(() => {
    if (!map) return;
    circleRef.current?.setMap(null);
    circleRef.current = null;
    if (radiusKm === null) return;
    circleRef.current = new google.maps.Circle({
      map,
      center: center.point,
      radius: radiusKm * 1000,
      strokeColor: "#2563eb",
      strokeOpacity: 0.7,
      strokeWeight: 1.5,
      fillColor: "#2563eb",
      fillOpacity: 0.06,
      clickable: false,
    });
    const [w, s, e, n] = bboxAround(center.point, radiusKm);
    map.fitBounds({ west: w, south: s, east: e, north: n }, 24);
    return () => {
      circleRef.current?.setMap(null);
      circleRef.current = null;
    };
  }, [map, radiusKm, center]);

  useEffect(() => {
    if (map && focusLat !== null && focusLng !== null) map.panTo({ lat: focusLat, lng: focusLng });
  }, [map, focusLat, focusLng]);

  return null;
}

function Legend() {
  return (
    <details className="absolute bottom-6 left-3 rounded bg-white/95 text-xs text-neutral-800 shadow" open>
      <summary className="cursor-pointer px-2 py-1 font-medium">Legend</summary>
      <ul className="max-h-48 overflow-auto px-2 pb-2">
        {CATEGORIES.map((c) => (
          <li key={c.id} className="flex items-center gap-2">
            <span className="inline-block h-3 w-3 rounded-full" style={{ background: c.color }} />
            {c.name}
          </li>
        ))}
      </ul>
    </details>
  );
}

function NoKeyNotice() {
  return (
    <div className="flex h-full items-center justify-center bg-neutral-100 p-6 dark:bg-neutral-800">
      <p className="max-w-sm rounded border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
        Set <code>NEXT_PUBLIC_GOOGLE_MAPS_API_KEY</code> in <code>.env</code> to see the map. Filters and the event list
        still work, showing events within {LIST_ONLY_RADIUS_KM} km of Philadelphia.
      </p>
    </div>
  );
}
