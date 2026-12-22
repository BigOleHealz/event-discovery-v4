"use client";

import type { RsvpStatus } from "@event-discovery/db/types";
import { useEffect, useEffectEvent, useState } from "react";
import { authClient } from "@/lib/auth-client";
import { eventPath } from "@/lib/event-path";
import { isInAppBrowser } from "@/lib/in-app-browser";
import { rememberRsvp, takePendingRsvp } from "@/lib/pending-rsvp";

type State = { loaded: boolean; signedIn: boolean; status: RsvpStatus | null; busy: boolean; error: string | null };

/**
 * The visitor's RSVP to one event. Signed-out visitors are sent to sign in, and their answer is saved
 * when they come back to the event. Each RSVP also teaches "For you" what the user likes. Mount once per event (use a `key`).
 */
export function useRsvp(eventId: string, onChange?: () => void) {
  const [state, setState] = useState<State>({ loaded: false, signedIn: false, status: null, busy: false, error: null });

  const savePending = useEffectEvent((next: RsvpStatus, prev: RsvpStatus | null) => save(next, prev));

  useEffect(() => {
    const ctrl = new AbortController();
    fetch(`/api/events/${eventId}/rsvp`, { signal: ctrl.signal })
      .then((r) => {
        if (!r.ok) throw new Error(String(r.status));
        return r.json() as Promise<{ status: RsvpStatus | null; signedIn: boolean }>;
      })
      .then((d) => {
        if (ctrl.signal.aborted) return;
        setState({ loaded: true, signedIn: d.signedIn, status: d.status, busy: false, error: null });
        // Taken even when still signed out, so an abandoned sign-in doesn't count later.
        const pending = takePendingRsvp(eventId);
        if (pending && d.signedIn && pending !== d.status) void savePending(pending, d.status);
      })
      .catch(() => {
        if (!ctrl.signal.aborted) setState((s) => ({ ...s, error: "Couldn't check whether you're going." }));
      });
    return () => ctrl.abort();
  }, [eventId]);

  // Going back from Google can restore this page exactly as it was left, with the button still waiting.
  useEffect(() => {
    const onShow = (e: PageTransitionEvent) => {
      if (!e.persisted) return;
      takePendingRsvp(eventId);
      setState((s) => ({ ...s, busy: false }));
    };
    window.addEventListener("pageshow", onShow);
    return () => window.removeEventListener("pageshow", onShow);
  }, [eventId]);

  async function signIn(answer: RsvpStatus) {
    if (isInAppBrowser(navigator.userAgent)) {
      setState((s) => ({
        ...s,
        error: "Open this page in Safari or Chrome to sign in. Google doesn't allow it inside other apps.",
      }));
      return;
    }
    setState((s) => ({ ...s, busy: true, error: null }));
    rememberRsvp(eventId, answer);
    const res = await authClient.signIn
      .social({ provider: "google", callbackURL: eventPath(eventId) })
      .catch(() => ({ error: true }));
    if (res.error) {
      takePendingRsvp(eventId);
      setState((s) => ({ ...s, busy: false, error: "Sign-in isn't available right now." }));
    }
  }

  async function save(next: RsvpStatus | null, prev: RsvpStatus | null) {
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

  /** Sets this answer, or clears it when it is already the current one. */
  function toggle(value: RsvpStatus) {
    if (!state.signedIn) return signIn(value);
    return save(state.status === value ? null : value, state.status);
  }

  return { status: state.status, disabled: !state.loaded || state.busy, error: state.error, toggle };
}
