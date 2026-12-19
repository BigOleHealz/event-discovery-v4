"use client";

import { AdvancedMarker, Pin, useMap } from "@vis.gl/react-google-maps";
import { categoryColor } from "@event-discovery/db/categories";
import type { MapEvent } from "@event-discovery/db/types";
import { MarkerClusterer, type Renderer } from "@googlemaps/markerclusterer";
import { useCallback, useEffect, useRef, useState } from "react";

/** A neutral circle with the count, so cluster colours never read as a category colour. */
const clusterRenderer: Renderer = {
  render: ({ count, position }) => {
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

/**
 * Category-coloured pins that merge into count bubbles when zoomed out. Clicking a bubble zooms in.
 * The selected event is drawn outside the clusterer so it never disappears into a bubble. Pins stay
 * individual above zoom 16 (the clusterer's default), so events at one venue are not merged forever.
 */
export function ClusteredEventMarkers({
  events,
  selectedId,
  onSelect,
}: {
  events: MapEvent[];
  selectedId: string | null;
  onSelect: (e: MapEvent) => void;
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
  const setMarkerRef = useCallback((marker: google.maps.marker.AdvancedMarkerElement | null, id: string) => {
    setMarkers((prev) => {
      if (marker && prev[id] === marker) return prev;
      if (!marker && !(id in prev)) return prev;
      if (marker) return { ...prev, [id]: marker };
      const next = { ...prev };
      delete next[id];
      return next;
    });
  }, []);

  const selected = selectedId ? events.find((e) => e.id === selectedId) : undefined;

  return (
    <>
      {events
        .filter((e) => e.id !== selectedId)
        .map((e) => (
          <ClusterablePin key={e.id} event={e} onSelect={onSelect} setMarkerRef={setMarkerRef} />
        ))}
      {selected && (
        // Separate element with its own key, so it mounts straight onto the map rather than through the clusterer.
        <AdvancedMarker
          key={`selected-${selected.id}`}
          position={{ lat: selected.lat, lng: selected.lng }}
          title={selected.title}
          zIndex={2000}
          onClick={() => onSelect(selected)}
        >
          <Pin background={categoryColor(selected.categoryId)} borderColor="#111827" glyphColor="#ffffff" scale={1.4} />
        </AdvancedMarker>
      )}
    </>
  );
}

type MarkerRefSetter = (marker: google.maps.marker.AdvancedMarkerElement | null, id: string) => void;

function ClusterablePin({
  event,
  onSelect,
  setMarkerRef,
}: {
  event: MapEvent;
  onSelect: (e: MapEvent) => void;
  setMarkerRef: MarkerRefSetter;
}) {
  // A stable ref callback: an inline one would detach and reattach on every render.
  const ref = useCallback((m: google.maps.marker.AdvancedMarkerElement | null) => setMarkerRef(m, event.id), [setMarkerRef, event.id]);
  return (
    <AdvancedMarker
      ref={ref}
      position={{ lat: event.lat, lng: event.lng }}
      title={event.title}
      zIndex={10}
      onClick={() => onSelect(event)}
    >
      <Pin background={categoryColor(event.categoryId)} borderColor="#ffffff" glyphColor="#ffffff" />
    </AdvancedMarker>
  );
}
