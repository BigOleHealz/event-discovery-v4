"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { authClient } from "@/lib/auth-client";
import { useSignIn } from "./use-sign-in";

const ITEM = "flex min-h-11 w-full items-center px-4 text-left";

/** Phones only: a round button that opens the links the desktop header shows. */
export function AccountMenu({ name, signInEnabled }: { name: string | null; signInEnabled: boolean }) {
  const [open, setOpen] = useState(false);
  const { signIn, error } = useSignIn();
  const ref = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      buttonRef.current?.focus();
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={ref} className="relative">
      <button
        ref={buttonRef}
        type="button"
        aria-expanded={open}
        aria-label={name ? `${initials(name)}, account: ${name}` : "Account"}
        onClick={() => setOpen((o) => !o)}
        className="flex h-11 w-11 items-center justify-center rounded-full border bg-white text-sm font-semibold shadow-sm dark:bg-neutral-900"
      >
        {name ? (
          initials(name)
        ) : (
          <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
            <circle cx="12" cy="8" r="4" />
            <path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7" />
          </svg>
        )}
      </button>
      {open && (
        <div className="absolute right-0 top-13 w-60 overflow-hidden rounded-xl border bg-white py-1 shadow-lg dark:bg-neutral-900">
          {name && <p className="truncate px-4 py-2 text-sm text-neutral-600 dark:text-neutral-400">{name}</p>}
          <Link href="/my-events" className={ITEM} onClick={() => setOpen(false)}>
            My events
          </Link>
          <Link href="/invite" className={ITEM} onClick={() => setOpen(false)}>
            Invite friends
          </Link>
          {name ? (
            <>
              <button
                type="button"
                className={ITEM}
                onClick={() => authClient.signOut().then(() => window.location.reload())}
              >
                Sign out
              </button>
              <Link href="/account/delete" className={ITEM} onClick={() => setOpen(false)}>
                Delete account
              </Link>
            </>
          ) : signInEnabled ? (
            <>
              <button type="button" className={ITEM} onClick={() => signIn(window.location.pathname)}>
                Sign in with Google
              </button>
              {error && (
                <p role="alert" className="px-4 pb-2 text-sm text-red-600 dark:text-red-400">
                  {error}
                </p>
              )}
            </>
          ) : (
            <p className="px-4 py-2 text-sm text-neutral-600 dark:text-neutral-400">Google sign-in not configured</p>
          )}
          <Link href="/privacy" className={ITEM} onClick={() => setOpen(false)}>
            Privacy policy
          </Link>
        </div>
      )}
    </div>
  );
}

function initials(name: string): string {
  const words = name.trim().split(/\s+/);
  return [words[0], words.length > 1 ? words.at(-1) : ""].map((w) => w?.[0]?.toUpperCase() ?? "").join("");
}
