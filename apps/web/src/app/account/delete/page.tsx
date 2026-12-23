import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { SignInToInvite } from "@/app/invite/sign-in-button";
import { MUTED, SECONDARY } from "@/app/invite/ui";
import { SITE_TITLE } from "@/components/event-format";
import { googleConfigured } from "@/lib/auth";
import { getSessionUser } from "@/lib/invite-session";
import { DeleteButton } from "./delete-button";

export const metadata: Metadata = { title: `Delete your account · ${SITE_TITLE}`, robots: { index: false } };

export default function DeleteAccountPage() {
  return (
    <main className="mx-auto w-full max-w-xl px-4 pt-2 pb-[max(1.5rem,env(safe-area-inset-bottom))] md:p-6">
      <Link href="/" className="inline-flex min-h-11 items-center text-sm underline">
        ← Back to the map
      </Link>
      <h1 className="mt-2 text-2xl font-semibold">Delete your account?</h1>
      <Suspense fallback={<p className={`mt-4 text-sm ${MUTED}`}>Loading…</p>}>
        <Content />
      </Suspense>
    </main>
  );
}

async function Content() {
  const user = await getSessionUser();
  if (!user) {
    return (
      <div className="mt-4 space-y-4">
        <p>Sign in to the account you want to delete.</p>
        {googleConfigured ? (
          <SignInToInvite returnTo="/account/delete" />
        ) : (
          <p className={`text-sm ${MUTED}`}>Google sign-in is not configured.</p>
        )}
      </div>
    );
  }
  return (
    <>
      <p className="mt-4 break-words">
        This deletes the account for <strong>{user.email}</strong>. It can&apos;t be undone.
      </p>
      <h2 className="mt-6 font-semibold">What is deleted</h2>
      <ul className="mt-2 list-disc space-y-1 pl-5">
        <li>your name, email address and sign-in details</li>
        <li>the events you marked as going or interested</li>
        <li>the kinds of events and the artists you picked</li>
        <li>the invites you sent, and their counts</li>
      </ul>
      <h2 className="mt-6 font-semibold">What your friends will notice</h2>
      <ul className="mt-2 list-disc space-y-1 pl-5">
        <li>Invite links you shared stop working.</li>
        <li>Friends who said they&apos;re going to an event stay marked as going.</li>
        <li>If you accepted a friend&apos;s invite, they still see that someone accepted, but you no longer count as going.</li>
      </ul>
      <div className="mt-8 flex flex-col gap-3">
        <DeleteButton />
        <Link href="/" className={SECONDARY}>
          Keep my account
        </Link>
      </div>
    </>
  );
}
