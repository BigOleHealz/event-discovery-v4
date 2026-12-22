"use client";

import { AdvancedMarker, Pin, useMap } from "@vis.gl/react-google-maps";
import { categoryColor } from "@event-discovery/db/categories";
import type { EventSummary } from "@event-discovery/db/types";
import { sharedCategory, type VenueGroup } from "@/lib/venue-groups";
import { MarkerClusterer, type Renderer } from "@googlemaps/markerclusterer";
import { useCallback, useEffect, useRef, useState } from "react";

/** How many events each clustered marker stands for (a venue pin stands for all of its events). */
const eventCounts = new WeakMap<object, number>();

/** A neutral circle with the number of events inside, so cluster colours never read as a category colour. */
const clusterRenderer: Renderer = {
  render: ({ count: pins, position, markers }) => {
    const count = markers?.reduce((sum, m) => sum + (eventCounts.get(m) ?? 1), 0) ?? pins;
    const size = count < 10 ? 36 : count < 100 ? 44 : 52;
    const el = document.createElement("div");
    el.textContent = String(count);
    el.setAttribute("aria-label", `${count} events`);
    Object.assign(el.style, {
      width: `${size}px`,
      height: `${size}px`,
      borderRadius: "9999px",
      background: "#1f2937",
      color: "#ffffff",
      border: "3px solid rgba(255,255,255,0.9)",
      boxShadow: "0 1px 4px rgba(0,0,0,0.4)",
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      font: "600 13px system-ui, sans-serif",
    });
    return new google.maps.marker.AdvancedMarkerElement({
      position,
      content: el,
      zIndex: 1000 + count,
    });
  },
};

const NEUTRAL_PIN = "#1f2937";

/** Pins sit below cluster bubbles (zIndex 1000+), so a bubble's count is never covered by a pin. */
const ACTIVE_Z = 500;

/**
 * One pin per venue: category-coloured, merging into count bubbles when zoomed out (click a bubble to
 * zoom in). A venue with several events gets a numbered pin that opens its list of events.
 * The pin for the selected event or venue is drawn outside the clusterer, under any bubble, so
 * selecting never hides a bubble's count and the pin never vanishes into one.
 */
export function ClusteredEventMarkers({
  groups,
  selectedId,
  selectedVenueKey,
  onSelectEvent,
  onSelectVenue,
}: {
  groups: VenueGroup[];
  selectedId: string | null;
  selectedVenueKey: string | null;
  onSelectEvent: (e: EventSummary) => void;
  onSelectVenue: (g: VenueGroup) => void;
}) {
  const map = useMap();
  const clusterer = useRef<MarkerClusterer | null>(null);
  const [markers, setMarkers] = useState<Record<string, google.maps.marker.AdvancedMarkerElement>>({});

  useEffect(() => {
    if (!map) return;
    const c = new MarkerClusterer({ map, renderer: clusterRenderer });
    clusterer.current = c;
    return () => {
      c.clearMarkers();
      c.setMap(null);
      clusterer.current = null;
    };
  }, [map]);

  useEffect(() => {
    const c = clusterer.current;
    if (!c) return;
    c.clearMarkers(true);
    c.addMarkers(Object.values(markers));
  }, [markers, map]);

  // Marker refs arrive as the pins mount and unmount; keep the map of live markers in step.
  const setMarkerRef = useCallback((marker: google.maps.marker.AdvancedMarkerElement | null, key: string, events = 1) => {
    if (marker) eventCounts.set(marker, events);
    setMarkers((prev) => {
      if (marker && prev[key] === marker) return prev;
      if (!marker && !(key in prev)) return prev;
      if (marker) return { ...prev, [key]: marker };
      const next = { ...prev };
      delete next[key];
      return next;
    });
  }, []);

  const isActive = (g: VenueGroup) =>
    g.key === selectedVenueKey || (selectedId !== null && g.events.some((e) => e.id === selectedId));
  const open = (g: VenueGroup) => (g.events.length > 1 ? onSelectVenue(g) : onSelectEvent(g.events[0]!));

  return (
    <>
      {groups
        .filter((g) => !isActive(g))
        .map((g) => (
          <ClusterablePin key={g.key} group={g} onOpen={open} setMarkerRef={setMarkerRef} />
        ))}
      {groups.filter(isActive).map((g) => (
        // Own key and no ref: mounts straight onto the map rather than through the clusterer.
        <VenuePin key={`active-${g.key}`} group={g} active zIndex={ACTIVE_Z} onOpen={open} />
      ))}
    </>
  );
}

type MarkerRefSetter = (marker: google.maps.marker.AdvancedMarkerElement | null, key: string, events: number) => void;

function ClusterablePin({
  group,
  onOpen,
  setMarkerRef,
}: {
  group: VenueGroup;
  onOpen: (g: VenueGroup) => void;
  setMarkerRef: MarkerRefSetter;
}) {
  // A stable ref callback: an inline one would detach and reattach on every render. It changes only when the
  // venue's event count does, which re-registers the marker with its new weight.
  const eventCount = group.events.length;
  const ref = useCallback(
    (m: google.maps.marker.AdvancedMarkerElement | null) => setMarkerRef(m, group.key, eventCount),
    [setMarkerRef, group.key, eventCount],
  );
  return <VenuePin group={group} markerRef={ref} zIndex={10} onOpen={onOpen} />;
}

function VenuePin({
  group,
  active = false,
  zIndex,
  markerRef,
  onOpen,
}: {
  group: VenueGroup;
  active?: boolean;
  zIndex: number;
  markerRef?: (m: google.maps.marker.AdvancedMarkerElement | null) => void;
  onOpen: (g: VenueGroup) => void;
}) {
  const many = group.events.length > 1;
  const category = sharedCategory(group);
  const title = many
    ? `${group.venueName ?? "Venue"}: ${group.events.length} events`
    : group.events[0]!.title;
  return (
    <AdvancedMarker
      ref={markerRef}
      position={{ lat: group.lat, lng: group.lng }}
      title={title}
      zIndex={zIndex}
      onClick={() => onOpen(group)}
    >
      <Pin
        background={category ? categoryColor(category) : NEUTRAL_PIN}
        borderColor={active ? "#111827" : "#ffffff"}
        glyphColor="#ffffff"
        glyph={many ? String(group.events.length) : undefined}
        scale={active ? 1.4 : 1}
      />
    </AdvancedMarker>
  );
}
