import { authClient } from "./auth-client";
import { isInAppBrowser } from "./in-app-browser";

/**
 * Sends the visitor to Google, to come back to `callbackURL`. Returns null when on the way there,
 * or a message to show when that can't happen.
 */
export async function signInWithGoogle(callbackURL: string): Promise<string | null> {
  if (isInAppBrowser(navigator.userAgent)) {
    return "Open this page in Safari or Chrome to sign in. Google doesn't allow it inside other apps.";
  }
  const res = await authClient.signIn.social({ provider: "google", callbackURL }).catch(() => ({ error: true }));
  return res.error ? "Couldn't start signing in. Check your connection and try again." : null;
}
