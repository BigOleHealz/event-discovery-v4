import type { Metadata } from "next";
import Link from "next/link";
import { PRIMARY } from "@/app/invite/ui";
import { SITE_TITLE } from "@/components/event-format";

export const metadata: Metadata = { title: `Account deleted · ${SITE_TITLE}`, robots: { index: false } };

export default function AccountDeletedPage() {
  return (
    <main className="mx-auto w-full max-w-xl px-4 pt-8 pb-[max(1.5rem,env(safe-area-inset-bottom))] md:p-6">
      <h1 className="text-2xl font-semibold">Your account is deleted</h1>
      <p className="mt-4">You&apos;re signed out. You can still browse events, and signing in again starts a new account.</p>
      <Link href="/" className={`mt-6 ${PRIMARY}`}>
        See events nearby
      </Link>
    </main>
  );
}
