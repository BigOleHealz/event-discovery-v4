"use client";

import Link from "next/link";
import { authClient } from "@/lib/auth-client";
import { useSignIn } from "./use-sign-in";

export function SignInButton({ enabled }: { enabled: boolean }) {
  const { signIn, error } = useSignIn();
  if (!enabled) {
    return (
      <span className="text-xs text-neutral-500 dark:text-neutral-400" title="Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in .env">
        Google sign-in not configured
      </span>
    );
  }
  return (
    <div className="flex items-center gap-3">
      {error && (
        <p role="alert" className="max-w-xs text-xs text-red-600 dark:text-red-400">
          {error}
        </p>
      )}
      <button
        type="button"
        className="rounded bg-neutral-900 px-3 py-1.5 text-sm text-white hover:bg-neutral-700"
        onClick={() => signIn(window.location.pathname)}
      >
        Sign in with Google
      </button>
    </div>
  );
}

export function SignOutButton({ name }: { name: string }) {
  return (
    <div className="flex items-center gap-3 text-sm">
      <span>{name}</span>
      <button
        type="button"
        className="rounded border px-3 py-1.5 hover:bg-neutral-100 dark:hover:bg-neutral-800 dark:hover:bg-neutral-800"
        onClick={() => authClient.signOut().then(() => window.location.reload())}
      >
        Sign out
      </button>
      <Link href="/account/delete" className="whitespace-nowrap underline-offset-2 hover:underline">
        Delete account
      </Link>
    </div>
  );
}
