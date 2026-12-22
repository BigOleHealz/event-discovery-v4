"use client";

import type { RsvpStatus } from "@event-discovery/db/types";
import { useEffect, useState } from "react";
import { authClient } from "@/lib/auth-client";
import { eventPath } from "@/lib/event-path";
import { isInAppBrowser } from "@/lib/in-app-browser";

type State = { loaded: boolean; signedIn: boolean; status: RsvpStatus | null; busy: boolean; error: string | null };

/**
 * The visitor's RSVP to one event. Signed-out visitors are sent to sign in and come back to the
 * event. Each RSVP also teaches "For you" what the user likes. Mount once per event (use a `key`).
 */
export function useRsvp(eventId: string, onChange?: () => void) {
  const [state, setState] = useState<State>({ loaded: false, signedIn: false, status: null, busy: false, error: null });

  useEffect(() => {
    const ctrl = new AbortController();
    fetch(`/api/events/${eventId}/rsvp`, { signal: ctrl.signal })
      .then((r) => {
        if (!r.ok) throw new Error(String(r.status));
        return r.json() as Promise<{ status: RsvpStatus | null; signedIn: boolean }>;
      })
      .then((d) => setState({ loaded: true, signedIn: d.signedIn, status: d.status, busy: false, error: null }))
      .catch(() => {
        if (!ctrl.signal.aborted) setState((s) => ({ ...s, error: "Couldn't check whether you're going." }));
      });
    return () => ctrl.abort();
  }, [eventId]);

  async function signIn() {
    if (isInAppBrowser(navigator.userAgent)) {
      setState((s) => ({
        ...s,
        error: "Open this page in Safari or Chrome to sign in. Google doesn't allow it inside other apps.",
      }));
      return;
    }
    setState((s) => ({ ...s, busy: true, error: null }));
    const res = await authClient.signIn
      .social({ provider: "google", callbackURL: eventPath(eventId) })
      .catch(() => ({ error: true }));
    if (res.error) setState((s) => ({ ...s, busy: false, error: "Sign-in isn't available right now." }));
  }

  /** Sets this answer, or clears it when it is already the current one. */
  async function toggle(value: RsvpStatus) {
    if (!state.signedIn) return signIn();
    const prev = state.status;
    const next = prev === value ? null : value;
    setState((s) => ({ ...s, status: next, busy: true, error: null }));
    const res = await fetch(`/api/events/${eventId}/rsvp`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ status: next }),
    }).catch(() => null);
    if (res?.ok) {
      setState((s) => ({ ...s, busy: false }));
      onChange?.();
    } else {
      setState((s) => ({ ...s, status: prev, busy: false, error: "Couldn't save. Try again." }));
    }
  }

  return { status: state.status, disabled: !state.loaded || state.busy, error: state.error, toggle };
}
