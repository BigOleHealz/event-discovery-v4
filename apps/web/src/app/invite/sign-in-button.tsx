"use client";

import { authClient } from "@/lib/auth-client";
import { PRIMARY } from "./ui";

/** Signs in and comes back to the invite screen for the same event. */
export function SignInToInvite({ returnTo }: { returnTo: string }) {
  return (
    <button
      type="button"
      className={PRIMARY}
      onClick={() => authClient.signIn.social({ provider: "google", callbackURL: returnTo })}
    >
      Sign in with Google
    </button>
  );
}
