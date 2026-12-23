"use client";

import { useState } from "react";
import { signInWithGoogle } from "@/lib/sign-in";

/** Starts Google sign-in, and holds the message to show if it can't start. */
export function useSignIn() {
  const [error, setError] = useState<string | null>(null);
  async function signIn(callbackURL: string) {
    setError(null);
    setError(await signInWithGoogle(callbackURL));
  }
  return { signIn, error };
}
