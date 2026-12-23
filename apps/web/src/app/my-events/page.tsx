import { findRsvpEvents } from "@event-discovery/db";
import { categoryColor } from "@event-discovery/db/categories";
import type { RsvpEvent } from "@event-discovery/db/types";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { SignInToInvite } from "@/app/invite/sign-in-button";
import { CARD, MUTED, PRIMARY } from "@/app/invite/ui";
import { formatWhen, SITE_TITLE } from "@/components/event-format";
import { googleConfigured } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { eventPath } from "@/lib/event-path";
import { getSessionUser } from "@/lib/invite-session";
import { changedLabel, stillToCome } from "@/lib/my-events";

export const metadata: Metadata = { title: `My events · ${SITE_TITLE}`, robots: { index: false } };

export default function MyEventsPage() {
  return (
    <main className="mx-auto w-full max-w-xl px-4 pt-2 pb-[max(1.5rem,env(safe-area-inset-bottom))] md:p-6">
      <Link href="/" className="inline-flex min-h-11 items-center text-sm underline md:min-h-0">
        ← Back to the map
      </Link>
      <h1 className="mt-2 text-2xl font-semibold md:mt-4 md:text-xl">My events</h1>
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
      <div className="mt-4 space-y-3">
        <p className={MUTED}>Sign in to see the events you said you&apos;re going to or interested in.</p>
        {googleConfigured ? (
          <SignInToInvite returnTo="/my-events" />
        ) : (
          <p className={`text-sm ${MUTED}`}>Google sign-in is not configured.</p>
        )}
      </div>
    );
  }
  const events = stillToCome(await findRsvpEvents(getDb(), user.id), new Date());
  if (!events.length) {
    return (
      <div className="mt-4 space-y-4">
        <p className={MUTED}>Nothing coming up. Open an event and tap “I&apos;m going” or “Interested” to keep it here.</p>
        <Link href="/" className={PRIMARY}>
          Find events
        </Link>
      </div>
    );
  }
  return (
    <ul className={`mt-4 divide-y divide-neutral-300 dark:divide-neutral-700 ${CARD}`}>
      {events.map((e) => (
        <li key={e.id}>
          <Row event={e} />
        </li>
      ))}
    </ul>
  );
}

function Row({ event: e }: { event: RsvpEvent }) {
  const changed = changedLabel(e.status);
  return (
    <Link href={eventPath(e.id)} prefetch={false} className="flex items-start gap-3 p-4 hover:bg-neutral-50 dark:hover:bg-neutral-800">
      <span aria-hidden className="mt-1.5 h-3 w-3 shrink-0 rounded-full" style={{ background: categoryColor(e.categoryId) }} />
      <span className="min-w-0 flex-1">
        <span className="block font-semibold break-words">{e.title}</span>
        <span className={`mt-0.5 block text-sm ${MUTED}`}>
          <span className={e.status === "cancelled" ? "line-through" : ""}>{formatWhen(e.startsAt, e.endsAt)}</span>
          {e.venueName && ` · ${e.venueName}`}
        </span>
        {changed && (
          <span className="mt-2 inline-block rounded-lg bg-amber-100 px-2 py-1 text-sm font-medium text-amber-950 dark:bg-amber-950 dark:text-amber-100">
            {changed}
          </span>
        )}
      </span>
      <span
        className={`shrink-0 rounded-full border px-2.5 py-0.5 text-xs font-medium ${e.rsvp === "going" ? "border-emerald-700 bg-emerald-700 text-white" : "border-neutral-400 dark:border-neutral-600"}`}
      >
        {e.rsvp === "going" ? "Going" : "Interested"}
      </span>
    </Link>
  );
}
