"use client";

import {
  AdvancedMarker,
  APIProvider,
  InfoWindow,
  Map,
  Pin,
  useMap,
  type MapEvent as GoogleMapEvent,
} from "@vis.gl/react-google-maps";
import { CATEGORIES, categoryColor } from "@event-discovery/db/categories";
import type { MapEvent } from "@event-discovery/db/types";
import { useCallback, useEffect, useRef, useState } from "react";

/** Philadelphia City Hall: used until the browser shares a location. */
export const DEFAULT_CENTER = { lat: 39.9526, lng: -75.1652 };
const DEFAULT_ZOOM = 13;

const API_KEY = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY ?? "";
const MAP_ID = process.env.NEXT_PUBLIC_GOOGLE_MAPS_MAP_ID || "DEMO_MAP_ID";

type BBox = [number, number, number, number];

async function fetchEvents(bbox: BBox, signal: AbortSignal): Promise<MapEvent[]> {
  const res = await fetch(`/api/events?bbox=${bbox.map((n) => n.toFixed(5)).join(",")}`, { signal });
  if (!res.ok) throw new Error(`Event search failed (${res.status})`);
  return ((await res.json()) as { events: MapEvent[] }).events;
}

export function EventMap() {
  if (!API_KEY) return <NoKeyFallback />;
  return (
    <APIProvider apiKey={API_KEY}>
      <MapWithEvents />
    </APIProvider>
  );
}

function MapWithEvents() {
  const [events, setEvents] = useState<MapEvent[]>([]);
  const [selected, setSelected] = useState<MapEvent | null>(null);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const onIdle = useCallback((ev: GoogleMapEvent) => {
    const b = ev.map.getBounds();
    if (!b) return;
    const sw = b.getSouthWest();
    const ne = b.getNorthEast();
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    fetchEvents([sw.lng(), sw.lat(), ne.lng(), ne.lat()], ctrl.signal)
      .then((list) => {
        setEvents(list);
        setError(null);
      })
      .catch((e: unknown) => {
        if (!ctrl.signal.aborted) setError(e instanceof Error ? e.message : String(e));
      });
  }, []);

  return (
    <div className="relative h-full w-full">
      <Map
        defaultCenter={DEFAULT_CENTER}
        defaultZoom={DEFAULT_ZOOM}
        mapId={MAP_ID}
        gestureHandling="greedy"
        onIdle={onIdle}
        className="h-full w-full"
      >
        <CenterOnUser />
        {events.map((e) => (
          <AdvancedMarker
            key={e.id}
            position={{ lat: e.lat, lng: e.lng }}
            title={e.title}
            onClick={() => setSelected(e)}
          >
            <Pin background={categoryColor(e.categoryId)} borderColor="#ffffff" glyphColor="#ffffff" />
          </AdvancedMarker>
        ))}
        {selected && (
          <InfoWindow
            position={{ lat: selected.lat, lng: selected.lng }}
            pixelOffset={[0, -36]}
            onCloseClick={() => setSelected(null)}
            headerContent={<strong>{selected.title}</strong>}
          >
            <EventDetails event={selected} />
          </InfoWindow>
        )}
      </Map>
      <Legend />
      {error && (
        <p className="absolute left-1/2 top-3 -translate-x-1/2 rounded bg-red-600 px-3 py-1 text-sm text-white shadow">
          {error}
        </p>
      )}
    </div>
  );
}

/** Pans to the browser's location once, if the user allows it. */
function CenterOnUser() {
  const map = useMap();
  const done = useRef(false);
  useEffect(() => {
    if (!map || done.current || !("geolocation" in navigator)) return;
    done.current = true;
    navigator.geolocation.getCurrentPosition(
      (pos) => map.panTo({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
      () => {
        // Denied or unavailable: stay on the default centre.
      },
      { enableHighAccuracy: false, timeout: 8000, maximumAge: 600_000 },
    );
  }, [map]);
  return null;
}

export function EventDetails({ event }: { event: MapEvent }) {
  const when = new Date(event.startsAt).toLocaleString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
  const price = formatPrice(event);
  return (
    <div className="max-w-xs space-y-1 text-sm text-neutral-800">
      <p>{when}</p>
      {event.venueName && (
        <p>
          {event.venueName}
          {event.venueAddress ? `, ${event.venueAddress}` : ""}
        </p>
      )}
      {price && <p>{price}</p>}
      {event.description && <p className="text-neutral-600">{event.description}</p>}
      {event.url && (
        <a href={event.url} target="_blank" rel="noopener noreferrer" className="text-blue-700 underline">
          Event page
        </a>
      )}
    </div>
  );
}

export function formatPrice(e: Pick<MapEvent, "priceMin" | "priceMax">): string | null {
  if (e.priceMin == null) return null;
  const min = Number(e.priceMin);
  const max = e.priceMax == null ? min : Number(e.priceMax);
  if (max === 0) return "Free";
  const fmt = (n: number) => `$${n % 1 === 0 ? n.toFixed(0) : n.toFixed(2)}`;
  return min === max ? fmt(min) : `${fmt(min)}–${fmt(max)}`;
}

function Legend() {
  return (
    <ul className="absolute bottom-6 left-3 max-h-[50%] overflow-auto rounded bg-white/95 p-2 text-xs text-neutral-800 shadow">
      {CATEGORIES.map((c) => (
        <li key={c.id} className="flex items-center gap-2">
          <span className="inline-block h-3 w-3 rounded-full" style={{ background: c.color }} />
          {c.name}
        </li>
      ))}
    </ul>
  );
}

/** Without a Maps key, list nearby events so the rest of the stack can still be tested locally. */
function NoKeyFallback() {
  const [events, setEvents] = useState<MapEvent[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const ctrl = new AbortController();
    const d = 0.15;
    fetchEvents(
      [DEFAULT_CENTER.lng - d, DEFAULT_CENTER.lat - d, DEFAULT_CENTER.lng + d, DEFAULT_CENTER.lat + d],
      ctrl.signal,
    )
      .then(setEvents)
      .catch((e: unknown) => {
        if (!ctrl.signal.aborted) setError(e instanceof Error ? e.message : String(e));
      });
    return () => ctrl.abort();
  }, []);

  return (
    <div className="mx-auto max-w-2xl space-y-4 p-6">
      <p className="rounded border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
        Set <code>NEXT_PUBLIC_GOOGLE_MAPS_API_KEY</code> in <code>.env</code> to see the map. Showing events near
        Philadelphia as a list instead.
      </p>
      {error && <p className="text-red-600">{error}</p>}
      {events === null && !error && <p>Loading events…</p>}
      <ul className="space-y-3">
        {events?.map((e) => (
          <li key={e.id} className="rounded border p-3" data-testid="event-row">
            <p className="flex items-center gap-2 font-medium">
              <span className="inline-block h-3 w-3 rounded-full" style={{ background: categoryColor(e.categoryId) }} />
              {e.title}
            </p>
            <EventDetails event={e} />
          </li>
        ))}
      </ul>
    </div>
  );
}
