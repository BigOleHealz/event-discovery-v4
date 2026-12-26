import { io } from "next/cache";
import Link from "next/link";
import { Suspense } from "react";
import { z } from "zod";
import { googleConfigured } from "@/lib/auth";
import { emailConfigured } from "@/lib/email";
import { CLOSED_EVENT_NOTICE, formatInviteWhen, inviteEventState } from "@/lib/invite-event";
import { EMAIL_NOT_CONFIGURED } from "@/lib/invite-links";
import { getSessionUser } from "@/lib/invite-session";
import { getInviteEvent, getInviteStats } from "@/lib/invites";
import { InviteForm } from "./invite-form";
import { PrivacyLink } from "./privacy-link";
import { SignInToInvite } from "./sign-in-button";
import { CARD, MUTED } from "./ui";

export default function InviteHome({ searchParams }: PageProps<"/invite">) {
  return (
    <main className="mx-auto w-full max-w-xl px-4 pt-2 pb-[max(1.5rem,env(safe-area-inset-bottom))] md:p-6">
      <Link href="/" className="inline-flex min-h-11 items-center text-sm underline md:min-h-0">
        ← Back to the map
      </Link>
      <h1 className="mt-2 text-2xl font-semibold md:mt-4 md:text-xl">Invite friends</h1>
      <Suspense fallback={<p className={`mt-4 text-sm ${MUTED}`}>Loading…</p>}>
        <Content searchParams={searchParams} />
      </Suspense>
      <PrivacyLink />
    </main>
  );
}

async function Content({ searchParams }: { searchParams: Promise<{ eventId?: string | string[] }> }) {
  const user = await getSessionUser();
  const { eventId } = await searchParams;
  const parsedId = z.uuid().safeParse(eventId);
  const event = parsedId.success ? await getInviteEvent(parsedId.data) : null;
  await io(); // a prefetch of this page must not freeze the time
  const now = new Date();
  const state = event ? inviteEventState(event, now) : "open";
  const stats = user && (await getInviteStats(user.id));

  return (
    <>
      {event && (
        <div className={`mt-4 p-4 ${CARD}`}>
          <p className="font-semibold break-words">{event.title}</p>
          <p className={`mt-1 text-sm ${MUTED}`}>
            {formatInviteWhen(event.startsAt, now)}
            {event.venueName && ` · ${event.venueName}`}
          </p>
        </div>
      )}
      {state !== "open" ? (
        <p className="mt-4">{CLOSED_EVENT_NOTICE[state]}</p>
      ) : user ? (
        <InviteForm key={event?.id} eventId={event?.id} emailNotice={emailConfigured ? null : EMAIL_NOT_CONFIGURED} />
      ) : (
        <div className="mt-4 space-y-3">
          <p className={MUTED}>Sign in to invite friends and see who&apos;s coming.</p>
          {googleConfigured ? (
            <SignInToInvite returnTo={event ? `/invite?eventId=${event.id}` : "/invite"} />
          ) : (
            <p className={`text-sm ${MUTED}`}>Google sign-in is not configured.</p>
          )}
        </div>
      )}
      {stats && <Stats stats={stats} />}
    </>
  );
}

function Stats({ stats }: { stats: Awaited<ReturnType<typeof getInviteStats>> }) {
  return (
    <>
      <h2 className="mt-8 text-lg font-semibold">Your invites</h2>
      <dl className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-4 md:text-center">
        {[
          ["Sent", stats.sent],
          ["Opened", stats.opened],
          ["Accepted", stats.accepted],
          ["Going", stats.broughtTotal],
        ].map(([label, n]) => (
          <div key={label} className={`flex flex-col-reverse p-3 ${CARD}`}>
            <dt className={`text-sm ${MUTED}`}>{label}</dt>
            <dd className="text-2xl font-semibold">{n}</dd>
          </div>
        ))}
      </dl>
      {stats.brought.length > 0 && (
        <ul className={`mt-4 divide-y divide-neutral-300 text-sm dark:divide-neutral-700 ${CARD}`}>
          {stats.brought.map((b) => (
            <li key={b.eventId} className="flex justify-between gap-3 p-3">
              <span className="min-w-0 break-words">{b.title}</span>
              <span className={`shrink-0 ${MUTED}`}>
                {b.people} {b.people === 1 ? "person" : "people"}
              </span>
            </li>
          ))}
        </ul>
      )}
      <p className={`mt-4 text-sm ${MUTED}`}>
        Going counts friends who said they&apos;re going through your link. We can&apos;t tell who actually showed up.
      </p>
    </>
  );
}
