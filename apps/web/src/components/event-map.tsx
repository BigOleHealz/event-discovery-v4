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
import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState, type ReactNode } from "react";
import {
  bboxAround,
  buildEventQuery,
  DEFAULT_FILTERS,
  formatMiles,
  milesToKm,
  type Filters,
  type Point,
} from "@/lib/filters";
import { latBelow, MAP_BOTTOM_PX, NEXT_SNAP, SNAP_CLASS, snapHeights, TOP_BAR_PX, type Snap } from "@/lib/sheet";
import { groupByLocation, type VenueGroup } from "@/lib/venue-groups";
import { ClusteredEventMarkers } from "./clustered-markers";
import { EventDetail } from "./event-detail";
import { EventList } from "./event-list";
import { FiltersPanel, type PlaceResult } from "./filters-panel";
import { FiltersScreen } from "./filters-screen";
import { ForYou } from "./for-you";
import { TopBar } from "./top-bar";
import { useIsPhone } from "./use-is-phone";
import { useSheet } from "./use-sheet";
import { FOR_YOU_RADIUS_KM } from "@/lib/personal";

/** Philadelphia City Hall: used until the browser shares a location. */
export const DEFAULT_CENTER: Point = { lat: 39.9526, lng: -75.1652 };
const DEFAULT_ZOOM = 13;
/** Without a map there are no bounds, so list events this far around the centre. */
const LIST_ONLY_RADIUS_KM = milesToKm(10);
/** The search API returns at most this many events. */
const MAX_EVENTS = 500;

const API_KEY = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY ?? "";
const MAP_ID = process.env.NEXT_PUBLIC_GOOGLE_MAPS_MAP_ID || "DEMO_MAP_ID";

type Geocode = (query: string) => Promise<(PlaceResult & { point: Point }) | null>;

/** `account` is the round account button shown on phones, where there is no page header. */
export function EventMap({ account }: { account: ReactNode }) {
  if (!API_KEY) return <Discovery mapEnabled={false} account={account} />;
  return (
    <APIProvider apiKey={API_KEY}>
      <MapDiscovery account={account} />
    </APIProvider>
  );
}

/** Adds place search (Geocoding) on top of the Maps API, then renders the discovery UI. */
function MapDiscovery({ account }: { account: ReactNode }) {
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
  return <Discovery mapEnabled geocode={geocode} account={account} />;
}

type Center = { point: Point; label: string; /** Bumps whenever the map should move to `point`. */ moveId: number };

function Discovery({
  mapEnabled,
  geocode,
  account,
}: {
  mapEnabled: boolean;
  geocode?: Geocode;
  account: ReactNode;
}) {
  const isPhone = useIsPhone();
  const { snap, setSnap, sheetRef, scrollRef, headerProps } = useSheet(isPhone);
  /** Where the sheet was before an event opened, to go back to. */
  const [snapBeforeDetail, setSnapBeforeDetail] = useState<Snap>("half");
  const [notice, setNotice] = useState<string | null>(null);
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

  const locateUser = useCallback((onFail?: () => void) => {
    if (!("geolocation" in navigator)) return onFail?.();
    navigator.geolocation.getCurrentPosition(
      (pos) =>
        setCenter((c) => ({
          point: { lat: pos.coords.latitude, lng: pos.coords.longitude },
          label: "your location",
          moveId: c.moveId + 1,
        })),
      () => {
        // Denied or unavailable: stay where we are.
        onFail?.();
      },
      { enableHighAccuracy: false, timeout: 8000, maximumAge: 600_000 },
    );
  }, []);

  // Ask once on load. If the user declines, the default centre stays.
  useEffect(() => {
    locateUser();
  }, [locateUser]);

  /** Same, but on request, so say so when it doesn't work. */
  const goToMyLocation = useCallback(() => {
    setNotice(null);
    locateUser(() => setNotice("Can't get your location. Check that it's allowed for this site."));
  }, [locateUser]);

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 6000);
    return () => clearTimeout(t);
  }, [notice]);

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

  /** On phones, opens the event with its pin visible above the sheet. */
  const selectEvent = useCallback(
    (e: MapEvent) => {
      setSelected(e);
      if (!detail) setSnapBeforeDetail(snap);
      setSnap("half");
    },
    [detail, snap, setSnap],
  );
  const closeDetail = () => {
    setSelected(null);
    setSnap(snapBeforeDetail);
  };
  /** A pin click opens either that single event or the venue's event list. */
  const selectEventFromPin = useCallback(
    (e: MapEvent) => {
      setVenueKey(null);
      selectEvent(e);
    },
    [selectEvent],
  );
  const selectVenue = useCallback(
    (g: VenueGroup) => {
      setSelected(null);
      setVenueKey(g.key);
      setSnap("half");
    },
    [setSnap],
  );

  const count = events.length >= MAX_EVENTS ? `${MAX_EVENTS}+` : String(events.length);
  const countLabel = `${count} ${events.length === 1 ? "event" : "events"}`;
  const picksLabel = `${forYouEvents.length} ${forYouEvents.length === 1 ? "pick" : "picks"}`;
  /** The line on the sheet's handle, all that shows when the sheet is lowered. */
  const sheetTitle = detail
    ? detail.title
    : venue
      ? `${venue.venueName ?? "This venue"}: ${venue.events.length} events`
      : tab === "for-you"
        ? forYouEvents.length
          ? `${picksLabel} for you`
          : "For you"
        : error
          ? "Couldn't load events"
          : loading
            ? "Loading events…"
            : `${countLabel} here`;
  const resultLabel =
    tab === "for-you"
      ? forYouEvents.length
        ? `Show ${picksLabel}`
        : "Show results"
      : loading
        ? "Loading…"
        : `Show ${countLabel}`;

  const filtersPanel = (fullScreen: boolean) => (
    <FiltersPanel
      filters={filters}
      onChange={setFilters}
      centerLabel={center.label}
      onUseMyLocation={goToMyLocation}
      onSearchPlace={searchPlace}
      fullScreen={fullScreen}
    />
  );

  return (
    <div className="relative h-full min-h-0 overflow-hidden md:flex">
      <TopBar
        filters={filters}
        onChange={setFilters}
        onOpenFilters={() => setFiltersOpen(true)}
        onSearchPlace={searchPlace}
        account={account}
        notice={notice}
      />
      <FiltersScreen
        open={filtersOpen && isPhone}
        onClose={() => setFiltersOpen(false)}
        onClear={() => setFilters(DEFAULT_FILTERS)}
        resultLabel={resultLabel}
      >
        {filtersPanel(true)}
      </FiltersScreen>

      {/* A bottom sheet over the map on phones, a sidebar from `md` up. */}
      <aside
        ref={sheetRef}
        aria-label="Events"
        data-snap={snap}
        className={`${SNAP_CLASS[snap]} absolute inset-x-0 bottom-0 z-10 flex flex-col rounded-t-2xl bg-white shadow-[0_-2px_12px_rgba(0,0,0,0.2)] transition-[height] duration-300 ease-out motion-reduce:transition-none md:static md:h-full md:w-96 md:shrink-0 md:rounded-none md:border-r md:shadow-none md:transition-none dark:bg-neutral-900`}
      >
        {mapEnabled && snap !== "full" && (
          <button
            type="button"
            onClick={goToMyLocation}
            aria-label="Go to my location"
            className="absolute -top-14 right-3 flex h-11 w-11 items-center justify-center rounded-full border bg-white text-blue-600 shadow md:hidden dark:bg-neutral-900 dark:text-blue-400"
          >
            <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
              <circle cx="12" cy="12" r="6" />
              <circle cx="12" cy="12" r="2" fill="currentColor" />
              <path d="M12 2v4M12 18v4M2 12h4M18 12h4" />
            </svg>
          </button>
        )}
        <div {...headerProps} className="shrink-0 touch-none select-none md:touch-auto md:select-auto">
          <button
            type="button"
            onClick={() => setSnap(NEXT_SNAP[snap])}
            aria-expanded={snap !== "peek"}
            className={`${detail && snap !== "peek" ? "h-11" : "h-[68px]"} flex w-full flex-col items-center px-4 pt-2 md:hidden`}
          >
            <span aria-hidden className="h-1.5 w-10 shrink-0 rounded-full bg-neutral-300 dark:bg-neutral-600" />
            <span className="sr-only">{snap === "full" ? "Lower the event list. " : "Raise the event list. "}</span>
            <span role="status" className={`my-auto max-w-full truncate font-semibold ${detail && snap !== "peek" ? "sr-only" : ""}`}>
              {sheetTitle}
            </span>
          </button>
          {!detail && (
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
                  className={`min-h-11 flex-1 border-b-2 px-4 py-2 font-medium md:min-h-0 ${tab === id ? "border-neutral-900 dark:border-neutral-100" : "border-transparent text-neutral-500 hover:text-neutral-800 dark:text-neutral-400 dark:hover:text-neutral-200"}`}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
        </div>
        {/* `inert` when lowered, so keyboards and screen readers don't land on rows that can't be seen. */}
        <div
          ref={scrollRef}
          inert={isPhone && snap === "peek"}
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain pb-[env(safe-area-inset-bottom)]"
        >
          {detail ? (
            <EventDetail event={detail} onBack={closeDetail} onRsvpChange={() => setRsvpVersion((v) => v + 1)} />
          ) : null}
          {/* Kept mounted behind the detail panel so "For you" state survives. */}
          <div hidden={Boolean(detail)}>
            <div className="hidden border-b md:block">{filtersPanel(false)}</div>
            {venue && (
              <>
                <div className="flex items-center justify-between gap-2 border-b bg-neutral-50 px-4 text-sm md:py-2 md:text-xs dark:bg-neutral-800">
                  <span className="min-w-0 truncate">
                    <strong>{venue.venueName ?? "This venue"}</strong>: {venue.events.length} events
                  </span>
                  <button
                    type="button"
                    className="min-h-11 shrink-0 underline md:min-h-0"
                    onClick={() => setVenueKey(null)}
                  >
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

      {/* On phones the map stops at the lowered sheet, so Google's logo and terms are never hidden for good. */}
      <div className="absolute inset-x-0 top-0 bottom-[calc(64px+env(safe-area-inset-bottom))] md:relative md:inset-auto md:min-h-0 md:flex-1">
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
            phoneSnap={isPhone ? snap : null}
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
  phoneSnap,
}: {
  groups: VenueGroup[];
  selectedId: string | null;
  selectedVenueKey: string | null;
  onSelectEvent: (e: MapEvent) => void;
  onSelectVenue: (g: VenueGroup) => void;
  center: Center;
  radiusKm: number | null;
  onBounds: (b: BBox) => void;
  /** The sheet's position on phones, null on desktop. */
  phoneSnap: Snap | null;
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
        disableDefaultUI={phoneSnap !== null}
        onIdle={onIdle}
        className="h-full w-full"
      >
        <MapController
          center={center}
          radiusKm={radiusKm}
          focusLat={active?.lat ?? null}
          focusLng={active?.lng ?? null}
          phoneSnap={phoneSnap}
        />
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
  phoneSnap,
}: {
  center: Center;
  radiusKm: number | null;
  /** When set, the map pans here (the active event or venue). */
  focusLat: number | null;
  focusLng: number | null;
  phoneSnap: Snap | null;
}) {
  const map = useMap();

  /** How much of the map the top bar and sheet cover, in px. Nothing on desktop. */
  const covered = () => {
    if (!phoneSnap || !map) return { top: 0, bottom: 0 };
    const sheet = snapHeights(map.getDiv().clientHeight + MAP_BOTTOM_PX)[phoneSnap];
    return { top: TOP_BAR_PX, bottom: sheet - MAP_BOTTOM_PX };
  };

  /** Pans so the point lands in the middle of the part of the map that can be seen. */
  const panIntoView = useEffectEvent((p: Point) => {
    if (!map) return;
    const { top, bottom } = covered();
    map.panTo({ lat: latBelow(p.lat, (bottom - top) / 2, map.getZoom() ?? DEFAULT_ZOOM), lng: p.lng });
  });

  const fitIntoView = useEffectEvent(([west, south, east, north]: BBox) => {
    const { top, bottom } = covered();
    map?.fitBounds({ west, south, east, north }, { top: top + 24, bottom: bottom + 24, left: 24, right: 24 });
  });

  const circleRef = useRef<google.maps.Circle | null>(null);

  // Move to a new centre only when asked (geolocation, place search), not on every render.
  // The first run places the starting centre, which on phones isn't the middle of the map.
  const lastMove = useRef(-1);
  useEffect(() => {
    if (!map || center.moveId === lastMove.current) return;
    lastMove.current = center.moveId;
    panIntoView(center.point);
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
    fitIntoView(bboxAround(center.point, radiusKm));
    return () => {
      circleRef.current?.setMap(null);
      circleRef.current = null;
    };
  }, [map, radiusKm, center]);

  useEffect(() => {
    if (map && focusLat !== null && focusLng !== null) panIntoView({ lat: focusLat, lng: focusLng });
  }, [map, focusLat, focusLng]);

  return null;
}

function Legend() {
  return (
    <details className="max-md:hidden absolute bottom-6 left-3 rounded bg-white/95 text-xs text-neutral-800 shadow" open>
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
    <div className="flex h-full justify-center bg-neutral-100 p-4 pt-36 md:items-center md:p-6 dark:bg-neutral-800">
      <p className="h-fit max-w-sm rounded border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
        Set <code>NEXT_PUBLIC_GOOGLE_MAPS_API_KEY</code> in <code>.env</code> to see the map. Filters and the event list
        still work, showing events within {formatMiles(LIST_ONLY_RADIUS_KM)} of Philadelphia.
      </p>
    </div>
  );
}
