"use client";

import type { RsvpStatus } from "@event-discovery/db/types";
import { useEffect, useState } from "react";

type State = { loaded: boolean; signedIn: boolean; status: RsvpStatus | null; saving: boolean; error: string | null };

/** "I'm going" / "Interested" toggles. Each RSVP also teaches "For you" what the user likes. */
export function RsvpButtons({ eventId, onChange }: { eventId: string; onChange?: () => void }) {
  const [state, setState] = useState<State>({ loaded: false, signedIn: false, status: null, saving: false, error: null });

  useEffect(() => {
    const ctrl = new AbortController();
    fetch(`/api/events/${eventId}/rsvp`, { signal: ctrl.signal })
      .then((r) => (r.ok ? (r.json() as Promise<{ status: RsvpStatus | null; signedIn: boolean }>) : null))
      .then((d) => d && setState({ loaded: true, signedIn: d.signedIn, status: d.status, saving: false, error: null }))
      .catch(() => {});
    return () => ctrl.abort();
  }, [eventId]);

  if (!state.loaded) return null;
  if (!state.signedIn) {
    return <p className="text-xs text-neutral-600 dark:text-neutral-400">Sign in to mark this event going or interested.</p>;
  }

  async function set(next: RsvpStatus | null) {
    const prev = state.status;
    setState((s) => ({ ...s, status: next, saving: true, error: null }));
    const res = await fetch(`/api/events/${eventId}/rsvp`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ status: next }),
    }).catch(() => null);
    if (res?.ok) {
      setState((s) => ({ ...s, saving: false }));
      onChange?.();
    } else {
      setState((s) => ({ ...s, status: prev, saving: false, error: "Couldn't save. Try again." }));
    }
  }

  const button = (value: RsvpStatus, label: string) => {
    const on = state.status === value;
    return (
      <button
        type="button"
        aria-pressed={on}
        disabled={state.saving}
        onClick={() => set(on ? null : value)}
        className={`min-h-11 rounded border px-4 md:min-h-0 md:px-3 md:py-1.5 ${on ? "border-emerald-700 bg-emerald-700 text-white dark:border-emerald-500 dark:bg-emerald-600" : "hover:bg-neutral-100 dark:hover:bg-neutral-800"}`}
      >
        {on ? `✓ ${label}` : label}
      </button>
    );
  };

  return (
    <div className="flex flex-wrap items-center gap-2" data-testid="rsvp">
      {button("going", "I'm going")}
      {button("interested", "Interested")}
      {state.error && <span className="text-xs text-red-600 dark:text-red-400">{state.error}</span>}
    </div>
  );
}
