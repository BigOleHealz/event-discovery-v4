"use client";

import Link from "next/link";
import { useState } from "react";
import { authClient } from "@/lib/auth-client";

type Props = { token: string; signedIn: boolean; signInEnabled: boolean; hasEvent: boolean };

export function AcceptPanel({ token, signedIn, signInEnabled, hasEvent }: Props) {
  const [state, setState] = useState<"idle" | "busy" | "done" | "error">("idle");
  const button = "rounded bg-neutral-900 px-4 py-2 text-sm text-white hover:bg-neutral-700 disabled:opacity-50 dark:bg-neutral-100 dark:text-neutral-900 dark:hover:bg-neutral-300";

  if (!signedIn) {
    if (!signInEnabled) return <p className="text-sm text-neutral-500 dark:text-neutral-400">Google sign-in is not configured.</p>;
    return (
      <button
        type="button"
        className={button}
        onClick={() => authClient.signIn.social({ provider: "google", callbackURL: `/invite/${token}` })}
      >
        Sign in with Google to accept
      </button>
    );
  }

  async function accept(rsvp: boolean) {
    setState("busy");
    const res = await fetch(`/api/invites/${token}/accept`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ rsvp }),
    });
    setState(res.ok ? "done" : "error");
  }

  if (state === "done") {
    return (
      <p className="text-sm">
        You&apos;re in.{" "}
        <Link className="underline" href="/">
          Open the map
        </Link>
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-3">
      {hasEvent ? (
        <button type="button" className={button} disabled={state === "busy"} onClick={() => accept(true)}>
          Accept and mark me as going
        </button>
      ) : null}
      <button
        type="button"
        className={hasEvent ? "text-sm underline" : button}
        disabled={state === "busy"}
        onClick={() => accept(false)}
      >
        {hasEvent ? "Just accept the invite" : "Accept invite"}
      </button>
      {state === "error" ? <p className="text-sm text-red-600 dark:text-red-400">Something went wrong. Try again.</p> : null}
    </div>
  );
}
