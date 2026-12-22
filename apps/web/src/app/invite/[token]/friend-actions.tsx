"use client";

import { useCallback, useEffect, useState } from "react";
import { authClient } from "@/lib/auth-client";
import { clearIntent, saveIntent, takeIntent } from "@/lib/invite-intent";
import { PRIMARY } from "../ui";

type Props = { token: string; signedIn: boolean; hasEvent: boolean };

/** The friend's one main button: sign in and go, or just go when already signed in. */
export function FriendActions({ token, signedIn, hasEvent }: Props) {
  const [state, setState] = useState<"idle" | "busy" | "done">("idle");
  const [error, setError] = useState<string | null>(null);

  const accept = useCallback(async () => {
    setState("busy");
    setError(null);
    const res = await fetch(`/api/invites/${token}/accept`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ rsvp: hasEvent }),
    }).catch(() => null);
    if (res?.ok) return setState("done");
    setState("idle");
    setError(res?.status === 409 ? "This event is no longer open." : "Something went wrong. Try again.");
  }, [token, hasEvent]);

  // Back from Google: finish what the tap started. Without that tap, loading the page accepts nothing.
  useEffect(() => {
    if (!signedIn) return clearIntent(sessionStorage);
    if (takeIntent(sessionStorage, token)) void (async () => accept())();
  }, [signedIn, token, accept]);

  async function signIn() {
    setState("busy");
    setError(null);
    saveIntent(sessionStorage, token);
    const back = `/invite/${token}`;
    const result = await authClient.signIn
      .social({ provider: "google", callbackURL: back, errorCallbackURL: back })
      .catch(() => null);
    if (result && !result.error) return; // on the way to Google
    clearIntent(sessionStorage);
    setState("idle");
    setError("Couldn't reach Google. Try again.");
  }

  if (state === "done") return <Accepted hasEvent={hasEvent} />;
  const label = hasEvent
    ? signedIn
      ? "I'm going"
      : "Sign in with Google and go"
    : signedIn
      ? "Accept invite"
      : "Sign in with Google to accept";
  return (
    <>
      {error && (
        <p role="alert" className="text-center text-sm text-red-700 dark:text-red-400">
          {error}
        </p>
      )}
      <button type="button" className={PRIMARY} disabled={state === "busy"} onClick={signedIn ? accept : signIn}>
        {state === "busy" ? "One moment…" : label}
      </button>
    </>
  );
}

export function Accepted({ hasEvent }: { hasEvent: boolean }) {
  return (
    <p role="status" className="flex min-h-12 items-center justify-center text-center font-semibold">
      {hasEvent ? "✓ You're going" : "✓ You're in"}
    </p>
  );
}
