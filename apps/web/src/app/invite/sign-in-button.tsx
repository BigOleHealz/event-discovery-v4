"use client";

import { useSignIn } from "@/components/use-sign-in";
import { PRIMARY } from "./ui";

/** Signs in and comes back to the invite screen for the same event. */
export function SignInToInvite({ returnTo }: { returnTo: string }) {
  const { signIn, error } = useSignIn();
  return (
    <>
      <button type="button" className={PRIMARY} onClick={() => signIn(returnTo)}>
        Sign in with Google
      </button>
      {error && (
        <p role="alert" className="text-sm text-red-700 dark:text-red-400">
          {error}
        </p>
      )}
    </>
  );
}
