import Link from "next/link";
import { MUTED } from "./ui";

/** On the invite pages because a friend's first visit, and first sign-in, is often there. */
export function PrivacyLink() {
  return (
    <Link href="/privacy" className={`flex min-h-11 items-center justify-center text-sm underline ${MUTED}`}>
      Privacy policy
    </Link>
  );
}
