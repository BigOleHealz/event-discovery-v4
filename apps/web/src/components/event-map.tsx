"use client";

import {
  AdvancedMarker,
  APIProvider,
  Map,
  useApiLoadingStatus,
  useMap,
  type MapEvent as GoogleMapEvent,
} from "@vis.gl/react-google-maps";
import { CATEGORIES } from "@event-discovery/db/categories";
import type { BBox, EventDetails, EventSearchResult, EventSummary } from "@event-discovery/db/types";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode, type RefObject } from "react";
import {
  activeFilterCount,
  bboxAround,
  bboxOf,
  buildEventQuery,
  DEFAULT_FILTERS,
  EVERYWHERE,
  formatMiles,
  milesToKm,
  type Filters,
  type Point,
} from "@/lib/filters";
import { COVERED_AREA, isCovered } from "@/lib/coverage";
import { eventIdFromPath, leaveEventPath, showEventPath } from "@/lib/event-path";
import { isLinkPreview } from "@/lib/link-preview";
import { PLACE_MESSAGES, searchPlace } from "@/lib/places";
import { latBelow, MAP_BOTTOM_PX, NEXT_SNAP, SNAP_CLASS, snapHeights, TOP_BAR_PX, type Snap } from "@/lib/sheet";
import { groupByLocation, type VenueGroup } from "@/lib/venue-groups";
import { ClusteredEventMarkers } from "./clustered-markers";
import { EventDetail } from "./event-detail";
import { eventTitle, formatCount, SITE_TITLE } from "./event-format";
import { EventList } from "./event-list";
import { FiltersPanel } from "./filters-panel";
import { FiltersScreen } from "./filters-screen";
import { FOR_YOU_URL, ForYou } from "./for-you";
import { MapBoundary } from "./map-boundary";
import { SearchBox } from "./search-box";
import { TopBar } from "./top-bar";
import { PHONE_QUERY, useIsPhone } from "./use-is-phone";
import { useOnline } from "./use-online";
import { useSheet } from "./use-sheet";
import { FOR_YOU_RADIUS_KM } from "@/lib/personal";

/** Used until the browser shares a location. */
const DEFAULT_CENTER: Point = COVERED_AREA.center;
const DEFAULT_ZOOM = 13;
/** Without a map there are no bounds, so list events this far around the centre. */
const LIST_ONLY_RADIUS_KM = milesToKm(10);
/** Roughly what a phone shows at `DEFAULT_ZOOM`, searched while the map is still loading. */
const STARTING_RADIUS_KM = 4;

const API_KEY = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY ?? "";
const MAP_ID = process.env.NEXT_PUBLIC_GOOGLE_MAPS_MAP_ID || "DEMO_MAP_ID";

const EMPTY_ACTION =
  "min-h-11 max-w-full truncate rounded-full border px-4 font-medium text-neutral-900 md:min-h-8 md:px-3 md:text-xs dark:text-neutral-100";

type Center = { point: Point; label: string; /** Bumps whenever the map should move to `point`. */ moveId: number };

/** `account` is the round account button shown on phones, where there is no page header. */
export function EventMap({
  account,
  initialEvent,
}: {
  account: ReactNode;
  /** Opened first, on an event's own page. */
  initialEvent?: EventDetails;
}) {
  const isPhone = useIsPhone();
  const [mapBroken, setMapBroken] = useState(false);
  const onMapBroken = useCallback(() => setMapBroken(true), []);
  /** Without a working map everything else carries on, searching around the centre. */
  const mapEnabled = Boolean(API_KEY) && !mapBroken;
  // Google calls this global when it refuses the key.
  useEffect(() => {
    const w = window as Window & { gm_authFailure?: () => void };
    w.gm_authFailure = onMapBroken;
    return () => {
      delete w.gm_authFailure;
    };
  }, [onMapBroken]);
  const { snap, setSnap, sheetRef, scrollRef, headerProps } = useSheet(isPhone, initialEvent ? "full" : "half");
  // Google allows a set number of maps a day, so none is started for someone who may only read one event.
  const [mapStarted, setMapStarted] = useState(false);
  const startsMap = useStartsMap(Boolean(initialEvent));
  if (!mapStarted && (startsMap || (initialEvent && isPhone && snap !== "full"))) setMapStarted(true);

  const listScroll = useRef(0);
  const [notice, setNotice] = useState<string | null>(null);
  const [filters, setFilters] = useState<Filters>(DEFAULT_FILTERS);
  /** The keyword search in effect; `id` changes with every search, so the map moves again for a repeated one. */
  const [search, setSearch] = useState({ keywords: "", id: 0 });
  const [center, setCenter] = useState<Center>({ point: DEFAULT_CENTER, label: `central ${COVERED_AREA.name}`, moveId: 0 });
  const [bounds, setBounds] = useState<BBox | null>(null);
  /** The list's area while an event is open, so the list is unchanged on the way back. */
  const [heldBounds, setHeldBounds] = useState<BBox | null>(null);

  // The address decides which event is open, so Back, Forward and shared links all work.
  // Next keeps this page mounted but hidden behind others: ignore their addresses.
  const pathname = usePathname();
  const [eventId, setEventId] = useState(initialEvent?.id ?? null);
  /** Where the sheet was before an event opened, to go back to. */
  const [snapBeforeEvent, setSnapBeforeEvent] = useState<Snap>("half");
  const pathEventId = pathname === "/" ? null : (eventIdFromPath(pathname) ?? eventId);
  if (pathEventId !== eventId) {
    setEventId(pathEventId);
    if (pathEventId && !eventId) {
      setSnapBeforeEvent(snap);
      setHeldBounds(bounds);
      // Leaves the event's pin visible above the sheet.
      setSnap("half");
    } else if (!pathEventId) {
      setSnap(snapBeforeEvent);
      setMapStarted(true);
    }
  }
  /** Events that have been opened, since they may not be in the current results. */
  const [opened, setOpened] = useState<Record<string, EventSummary & Partial<EventDetails>>>(
    initialEvent ? { [initialEvent.id]: initialEvent } : {},
  );
  /** Set when a multi-event venue pin is clicked: the list then shows only that venue's events. */
  const [venueKey, setVenueKey] = useState<string | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [tab, setTab] = useState<"all" | "for-you">("all");
  /** Bumped after an RSVP so "For you" re-ranks with the new signal. */
  const [rsvpVersion, setRsvpVersion] = useState(0);

  // Back from signing in on "For you". Read here, not while rendering, because the page is prerendered.
  useEffect(() => {
    if (window.location.pathname + window.location.search !== FOR_YOU_URL) return;
    window.history.replaceState(null, "", "/");
    void (async () => setTab("for-you"))();
  }, []);

  /** `onRequest` is true when the visitor asked for it, rather than the page on opening. */
  const locateUser = useCallback((onRequest: boolean, onFail?: () => void) => {
    if (!("geolocation" in navigator)) return onFail?.();
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const point = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        if (!onRequest && !isCovered(point)) {
          return setNotice(`We only have events around ${COVERED_AREA.name} so far, so we're showing you those.`);
        }
        setCenter((c) => ({ point, label: "your location", moveId: c.moveId + 1 }));
      },
      () => {
        // Denied or unavailable: stay where we are.
        onFail?.();
      },
      { enableHighAccuracy: false, timeout: 8000, maximumAge: 600_000 },
    );
  }, []);

  // Ask once on load. If the user declines, the default centre stays. A shared event stays in view instead.
  const startedOnEvent = useRef(Boolean(initialEvent));
  useEffect(() => {
    if (!startedOnEvent.current) locateUser(false);
  }, [locateUser]);

  /** Same, but on request, so say so when it doesn't work. */
  const goToMyLocation = useCallback(() => {
    setNotice(null);
    locateUser(true, () => setNotice("Can't get your location. Check that it's allowed for this site."));
  }, [locateUser]);

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), Math.max(6000, notice.length * 110));
    return () => clearTimeout(t);
  }, [notice]);

  const goToPlace = useCallback(async (query: string) => {
    const result = await searchPlace(query);
    if (result.status === "found") {
      const { label, point } = result.place;
      setCenter((c) => ({ point, label, moveId: c.moveId + 1 }));
    }
    return result.status;
  }, []);
  /** From the search box: the place replaces any keyword search, so the list shows what's on there. */
  const switchToPlace = useCallback(
    async (query: string) => {
      const status = await goToPlace(query);
      if (status === "found") {
        setSearch((s) => (s.keywords ? { keywords: "", id: s.id + 1 } : s));
        setVenueKey(null);
        setTab("all");
      }
      return status;
    },
    [goToPlace],
  );
  const searchEvents = useCallback(
    (keywords: string) => {
      setSearch((s) => (keywords || s.keywords ? { keywords, id: s.id + 1 } : s));
      if (!keywords) return;
      setVenueKey(null);
      setTab("all");
      setSnap("half");
      listScroll.current = 0;
      if (scrollRef.current) scrollRef.current.scrollTop = 0;
    },
    [scrollRef, setSnap],
  );

  // List-only mode has no map to report bounds, so use a box around the centre.
  const queryBounds = search.keywords
    ? EVERYWHERE
    : mapEnabled
      ? (heldBounds ?? bounds ?? bboxAround(center.point, STARTING_RADIUS_KM))
      : bboxAround(center.point, filters.radiusKm ?? LIST_ONLY_RADIUS_KM);
  const { events, total, loading, error, retry } = useEvents(queryBounds, filters, center.point, search.keywords);
  /** Where a keyword search's results are, for the map to show. */
  const found = useMemo(() => {
    const bbox = search.keywords && !loading && !error ? bboxOf(events) : null;
    return bbox && { bbox, searchId: search.id };
  }, [search, loading, error, events]);

  /** "For you" picks, reported by the panel so the map can show just them. */
  const [forYouEvents, setForYouEvents] = useState<EventSummary[]>([]);
  const listed = tab === "for-you" ? forYouEvents : events;
  const detail: (EventSummary & Partial<EventDetails>) | null = eventId ? (opened[eventId] ?? listed.find((e) => e.id === eventId) ?? null) : null;
  // With an event open the list holds still, so pins for the area on screen come from their own search.
  const around = useEvents(
    mapEnabled && !search.keywords && eventId && tab === "all" && bounds !== heldBounds ? bounds : null,
    filters,
    center.point,
  );
  const groups = useMemo(() => {
    if (!eventId) return groupByLocation(listed);
    const all = [...listed, ...(tab === "all" ? around.events : []), ...(detail ? [detail] : [])];
    return groupByLocation([...new globalThis.Map(all.map((e) => [e.id, e])).values()]);
  }, [listed, eventId, tab, around.events, detail]);
  const venue = venueKey ? (groups.find((g) => g.key === venueKey) ?? null) : null;

  const openEvent = useCallback(
    (e: EventSummary) => {
      setOpened((o) => (o[e.id] ? o : { ...o, [e.id]: e }));
      if (e.id !== eventId) showEventPath(e.id, eventId !== null);
    },
    [eventId],
  );
  /** A pin click opens either that single event or the venue's event list. */
  const openEventFromPin = useCallback(
    (e: EventSummary) => {
      setVenueKey(null);
      openEvent(e);
    },
    [openEvent],
  );
  const selectVenue = useCallback(
    (g: VenueGroup) => {
      setVenueKey(g.key);
      setSnap("half");
      setSnapBeforeEvent("half");
      if (eventId) leaveEventPath();
    },
    [eventId, setSnap],
  );

  // Search results and picks don't hold everything about an event, and Forward can lead to an event that is no longer in
  // memory: load the event in full.
  const [failedId, setFailedId] = useState<string | null>(null);
  const missingId = eventId && detail?.otherDates === undefined ? eventId : null;
  const onLoadFailed = useEffectEvent((id: string) => {
    if (detail) return setFailedId(id);
    setNotice("Couldn't open that event");
    window.history.replaceState(null, "", "/");
  });
  useEffect(() => {
    if (!missingId) return;
    const ctrl = new AbortController();
    fetch(`/api/events/${missingId}`, { signal: ctrl.signal })
      .then(async (res) => {
        if (!res.ok) throw new Error(String(res.status));
        const { event } = (await res.json()) as { event: EventDetails };
        setOpened((o) => ({ ...o, [event.id]: event }));
      })
      .catch(() => {
        if (!ctrl.signal.aborted) onLoadFailed(missingId);
      });
    return () => ctrl.abort();
  }, [missingId]);

  // The list and the event share one scroller: start each event at its top, and put the list back where it was.
  useLayoutEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = eventId ? 0 : listScroll.current;
  }, [eventId, scrollRef]);

  // Opening and closing an event doesn't load a page, so the tab's title is kept in step here.
  const tabTitle = detail ? `${eventTitle(detail)} · ${SITE_TITLE}` : null;
  useEffect(() => {
    if (!tabTitle) return;
    document.title = tabTitle;
    return () => {
      document.title = SITE_TITLE;
    };
  }, [tabTitle]);

  const onMapIdle = useCallback(
    (b: BBox) => {
      setBounds(b);
      if (!eventId) setHeldBounds(null);
    },
    [eventId],
  );

  const countLabel = formatCount(total);
  const picksLabel = `${forYouEvents.length} ${forYouEvents.length === 1 ? "pick" : "picks"}`;
  /** The line on the sheet's handle, all that shows when the sheet is lowered. */
  const sheetTitle = eventId
    ? (detail?.title ?? "Loading event…")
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
            : search.keywords
              ? `${countLabel} for “${search.keywords}”`
              : `${countLabel} here`;
  const resultLabel =
    tab === "for-you"
      ? forYouEvents.length
        ? `Show ${picksLabel}`
        : "Show results"
      : loading
        ? "Loading…"
        : `Show ${countLabel}`;

  const noMatches = search.keywords ? (
    <>
      <p>
        No events match “{search.keywords}”.
        {activeFilterCount(filters) > 0 && " Your filters may be hiding some."}
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        {activeFilterCount(filters) > 0 && (
          <button type="button" className={EMPTY_ACTION} onClick={() => setFilters(DEFAULT_FILTERS)}>
            Clear filters
          </button>
        )}
        <button
          type="button"
          className={EMPTY_ACTION}
          onClick={async () => {
            const status = await switchToPlace(search.keywords);
            setNotice(status === "found" ? null : PLACE_MESSAGES[status]);
          }}
        >
          Go to place: {search.keywords}
        </button>
      </div>
    </>
  ) : !isCovered(middleOf(queryBounds)) ? (
    <>
      <p>We only have events around {COVERED_AREA.name} so far.</p>
      <button
        type="button"
        className={`${EMPTY_ACTION} mt-3`}
        onClick={() => setCenter((c) => ({ point: DEFAULT_CENTER, label: `central ${COVERED_AREA.name}`, moveId: c.moveId + 1 }))}
      >
        Show {COVERED_AREA.name}
      </button>
    </>
  ) : undefined;

  const filtersPanel = (fullScreen: boolean) => (
    <FiltersPanel
      filters={filters}
      onChange={setFilters}
      centerLabel={center.label}
      onUseMyLocation={goToMyLocation}
      onSearchPlace={goToPlace}
      fullScreen={fullScreen}
    />
  );

  return (
    <div className="relative h-full min-h-0 overflow-hidden md:flex">
      {eventId ? (
        <button
          type="button"
          onClick={leaveEventPath}
          aria-label="Back to results"
          className="absolute top-[calc(0.5rem+env(safe-area-inset-top))] left-3 z-20 flex h-11 w-11 items-center justify-center rounded-full border bg-white shadow md:hidden dark:bg-neutral-900"
        >
          <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
            <path d="M20 12H5M11 6l-6 6 6 6" />
          </svg>
        </button>
      ) : (
        <TopBar
          filters={filters}
          onChange={setFilters}
          onOpenFilters={() => setFiltersOpen(true)}
          keywords={search.keywords}
          onSearchEvents={searchEvents}
          onSearchPlace={switchToPlace}
          account={account}
          notice={notice}
          onNotice={setNotice}
        />
      )}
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
        {snap !== "full" && (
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
            className={`${eventId && snap !== "peek" ? "h-11" : "h-[68px]"} flex w-full flex-col items-center px-4 pt-2 md:hidden`}
          >
            <span aria-hidden className="h-1.5 w-10 shrink-0 rounded-full bg-neutral-300 dark:bg-neutral-600" />
            <span className="sr-only">{snap === "full" ? "Lower the event list. " : "Raise the event list. "}</span>
            <span role="status" className={`my-auto max-w-full truncate font-semibold ${eventId && snap !== "peek" ? "sr-only" : ""}`}>
              {sheetTitle}
            </span>
          </button>
          {!eventId && (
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
          onScroll={(e) => {
            if (!eventId) listScroll.current = e.currentTarget.scrollTop;
          }}
          className={`min-h-0 flex-1 overflow-y-auto overscroll-contain ${eventId ? "" : "pb-[env(safe-area-inset-bottom)]"}`}
        >
          {detail ? (
            <EventDetail
              key={detail.id}
              event={detail}
              loadFailed={failedId === detail.id && detail.description === undefined}
              onBack={leaveEventPath}
              onOpen={openEvent}
              onRsvpChange={() => setRsvpVersion((v) => v + 1)}
            />
          ) : eventId ? (
            <p className="p-4 text-sm">Loading event…</p>
          ) : null}
          {/* Kept mounted behind the detail panel so "For you" state survives. */}
          <div hidden={Boolean(eventId)}>
            <div className="hidden border-b md:block">
              <div className="px-4 pt-3">
                <SearchBox keywords={search.keywords} onSearchEvents={searchEvents} onSearchPlace={switchToPlace} onNotice={setNotice} />
                <p role="status" className="text-xs text-neutral-600 dark:text-neutral-400">
                  {notice && <span className="block pt-2">{notice}</span>}
                </p>
              </div>
              {filtersPanel(false)}
            </div>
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
                <EventList key={venue.key} events={venue.events} total={venue.events.length} loading={false} error={null} selectedId={null} onSelect={openEvent} />
              </>
            )}
            <div hidden={Boolean(venue) || tab !== "for-you"}>
              <ForYou
                active={tab === "for-you"}
                filters={filters}
                center={center.point}
                radiusKm={filters.radiusKm ?? FOR_YOU_RADIUS_KM}
                refreshKey={rsvpVersion}
                onSelect={openEvent}
                onEvents={setForYouEvents}
              />
            </div>
            {!venue && tab === "all" && (
              <EventList events={events} total={total} loading={loading} error={error} onRetry={retry} selectedId={null} onSelect={openEvent} empty={noMatches} />
            )}
          </div>
        </div>
      </aside>

      {/* On phones the map stops at the lowered sheet, so Google's logo and terms are never hidden for good. */}
      <div className="absolute inset-x-0 top-0 bottom-[calc(64px+env(safe-area-inset-bottom))] md:relative md:inset-auto md:min-h-0 md:flex-1">
        {/* Always here, because removing a broken map can throw too, and only a boundary that stays can catch that. */}
        <MapBoundary onError={onMapBroken}>
          {mapEnabled && mapStarted && (
            <APIProvider apiKey={API_KEY}>
              <MapScriptStatus onFail={onMapBroken} />
              {!bounds && (
                <p className="absolute inset-x-0 top-36 text-center text-sm text-neutral-600 md:top-1/2 dark:text-neutral-400">
                  Loading the map…
                </p>
              )}
              <MapView
                groups={groups}
                selectedId={eventId}
                selectedVenueKey={eventId ? null : (venue?.key ?? null)}
                onSelectEvent={openEventFromPin}
                onSelectVenue={selectVenue}
                center={center}
                found={found}
                radiusKm={filters.radiusKm}
                onBounds={onMapIdle}
                phoneSnap={isPhone ? snap : null}
              />
            </APIProvider>
          )}
        </MapBoundary>
        {mapEnabled && !mapStarted && startsMap === false && (
          <div className="flex h-full justify-center bg-neutral-100 pt-[calc(0.5rem+env(safe-area-inset-top))] md:items-center md:pt-0 dark:bg-neutral-800">
            <button
              type="button"
              onClick={() => {
                setMapStarted(true);
                setSnap("half");
              }}
              className="h-11 rounded-full border bg-white px-5 text-sm font-semibold shadow dark:bg-neutral-900"
            >
              Show map
            </button>
          </div>
        )}
        {!mapEnabled && (
          <NoMapNotice>
            {API_KEY ? (
              <>
                The map isn&apos;t available right now. The list still works, and shows events within{" "}
                {formatMiles(filters.radiusKm ?? LIST_ONLY_RADIUS_KM)} of {center.label}.
              </>
            ) : (
              <>
                Set <code>NEXT_PUBLIC_GOOGLE_MAPS_API_KEY</code> in <code>.env</code> to see the map. Filters and the event
                list still work, showing events within {formatMiles(filters.radiusKm ?? LIST_ONLY_RADIUS_KM)} of {center.label}.
              </>
            )}
          </NoMapNotice>
        )}
      </div>
    </div>
  );
}

const neverChanges = () => () => {};

/**
 * Whether the map starts by itself: always, except for crawlers, and on phones when the page is one event's own.
 * Null until the browser has the page, because the server can't tell.
 */
function useStartsMap(onEvent: boolean): boolean | null {
  return useSyncExternalStore(
    neverChanges,
    () => !isLinkPreview(navigator.userAgent) && !(onEvent && window.matchMedia(PHONE_QUERY).matches),
    () => null,
  );
}

function MapScriptStatus({ onFail }: { onFail: () => void }) {
  const failed = useApiLoadingStatus() === "FAILED";
  useEffect(() => {
    if (failed) onFail();
  }, [failed, onFail]);
  return null;
}

/** Loads events for the current bounds and filters, cancelling any request still in flight. */
function useEvents(bounds: BBox | null, filters: Filters, center: Point, keywords = "") {
  const [result, setResult] = useState<EventSearchResult & { key: string; error: string | null }>({
    key: "",
    events: [],
    total: 0,
    error: null,
  });
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  useOnline(result.error ? retry : null);
  // The centre only matters to the query when a distance filter is on.
  const nearLat = filters.radiusKm === null ? null : center.lat;
  const nearLng = filters.radiusKm === null ? null : center.lng;
  const key = bounds ? JSON.stringify([bounds, filters, nearLat, nearLng, keywords, attempt]) : "";

  useEffect(() => {
    if (!bounds) return;
    const ctrl = new AbortController();
    const query = buildEventQuery({
      bbox: bounds,
      filters,
      keywords,
      center: { lat: nearLat ?? 0, lng: nearLng ?? 0 },
      now: new Date(),
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    });
    fetch(`/api/events?${query}`, { signal: ctrl.signal })
      .then(async (res) => {
        if (!res.ok) throw new Error(String(res.status));
        return (await res.json()) as EventSearchResult;
      })
      .then(({ events, total }) => setResult({ key, events, total, error: null }))
      .catch(() => {
        if (ctrl.signal.aborted) return;
        // The old events would look like matches for a search that never ran.
        setResult({ key, events: [], total: 0, error: "Couldn't load events. Check your connection and try again." });
      });
    return () => ctrl.abort();
    // `key` encodes every input; the objects themselves change identity too often to list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return { events: result.events, total: result.total, loading: key !== result.key, error: key === result.key ? result.error : null, retry };
}

function middleOf([west, south, east, north]: BBox): Point {
  return { lat: (south + north) / 2, lng: (west + east) / 2 };
}

/** Map positions that must outlive the map itself. */
interface HeldViews {
  last: google.maps.CameraOptions | null;
  /** The view to return to when the event closes. */
  beforeEvent: google.maps.CameraOptions | null;
  /** The last requested move, and the last radius fitted, that the map has already made. */
  moveId: number;
  fitted: string | null;
  /** The last keyword search whose results the map has moved to. */
  searchId: number | null;
}

/** Where a keyword search's results are. */
type Found = { bbox: BBox; searchId: number };

function MapView({
  groups,
  selectedId,
  selectedVenueKey,
  onSelectEvent,
  onSelectVenue,
  center,
  found,
  radiusKm,
  onBounds,
  phoneSnap,
}: {
  groups: VenueGroup[];
  selectedId: string | null;
  selectedVenueKey: string | null;
  onSelectEvent: (e: EventSummary) => void;
  onSelectVenue: (g: VenueGroup) => void;
  center: Center;
  found: Found | null;
  radiusKm: number | null;
  onBounds: (b: BBox) => void;
  /** The sheet's position on phones, null on desktop. */
  phoneSnap: Snap | null;
}) {
  // Held here because the map and its children are rebuilt after a visit to another page.
  const viewsRef = useRef<HeldViews>({ last: null, beforeEvent: null, moveId: -1, fitted: null, searchId: null });

  const onIdle = useCallback(
    (ev: GoogleMapEvent) => {
      const b = ev.map.getBounds();
      if (!b) return;
      viewsRef.current.last = { center: ev.map.getCenter()?.toJSON(), zoom: ev.map.getZoom() };
      const sw = b.getSouthWest();
      const ne = b.getNorthEast();
      // Rounded, so coming back to the same view is the same search.
      const round = (n: number) => Number(n.toFixed(5));
      onBounds([round(sw.lng()), round(sw.lat()), round(ne.lng()), round(ne.lat())]);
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
          found={found}
          radiusKm={radiusKm}
          focusLat={active?.lat ?? null}
          focusLng={active?.lng ?? null}
          eventOpen={selectedId !== null}
          viewsRef={viewsRef}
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
  found,
  radiusKm,
  focusLat,
  focusLng,
  eventOpen,
  viewsRef,
  phoneSnap,
}: {
  center: Center;
  found: Found | null;
  radiusKm: number | null;
  /** When set, the map pans here (the active event or venue). */
  focusLat: number | null;
  focusLng: number | null;
  eventOpen: boolean;
  viewsRef: RefObject<HeldViews>;
  phoneSnap: Snap | null;
}) {
  const map = useMap();

  /** How much of the map the top bar and sheet cover, in px. Nothing on desktop. */
  const covered = () => {
    if (!phoneSnap || !map) return { top: 0, bottom: 0 };
    const sheet = snapHeights(map.getDiv().clientHeight + MAP_BOTTOM_PX)[phoneSnap];
    return { top: eventOpen ? 0 : TOP_BAR_PX, bottom: sheet - MAP_BOTTOM_PX };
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
  // The first run places the starting centre, which on phones isn't the middle of the map. A map
  // rebuilt after a visit to another page goes back to where it was instead.
  useEffect(() => {
    if (!map) return;
    const views = viewsRef.current;
    if (center.moveId !== views.moveId) {
      views.moveId = center.moveId;
      panIntoView(center.point);
    } else if (views.last) {
      map.moveCamera(views.last);
    }
  }, [map, center, viewsRef]);

  // Remember the view when an event opens, and return to it when the event closes. Runs before the
  // pan below. An event opened from its link has no earlier view, so closing it stays put.
  const wasOpen = useRef(eventOpen);
  useEffect(() => {
    if (!map || wasOpen.current === eventOpen) return;
    wasOpen.current = eventOpen;
    if (eventOpen) {
      viewsRef.current.beforeEvent = { center: map.getCenter()?.toJSON(), zoom: map.getZoom() };
    } else if (viewsRef.current.beforeEvent) {
      map.moveCamera(viewsRef.current.beforeEvent);
      viewsRef.current.beforeEvent = null;
    }
  }, [map, eventOpen, viewsRef]);

  // Draw the search radius, and fit the view to it when it changes.
  useEffect(() => {
    if (!map) return;
    circleRef.current?.setMap(null);
    circleRef.current = null;
    if (radiusKm === null) {
      viewsRef.current.fitted = null;
      return;
    }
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
    const fit = `${center.moveId}:${radiusKm}`;
    if (viewsRef.current.fitted !== fit) {
      viewsRef.current.fitted = fit;
      fitIntoView(bboxAround(center.point, radiusKm));
    }
    return () => {
      circleRef.current?.setMap(null);
      circleRef.current = null;
    };
  }, [map, radiusKm, center, viewsRef]);

  // Show the results of a new keyword search. Later filter changes leave the map where the visitor put it.
  useEffect(() => {
    if (!map || !found || viewsRef.current.searchId === found.searchId) return;
    viewsRef.current.searchId = found.searchId;
    fitIntoView(found.bbox);
  }, [map, found, viewsRef]);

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

function NoMapNotice({ children }: { children: ReactNode }) {
  return (
    <div className="flex h-full justify-center bg-neutral-100 p-4 pt-36 md:items-center md:p-6 dark:bg-neutral-800">
      <p className="h-fit max-w-sm rounded border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
        {children}
      </p>
    </div>
  );
}
