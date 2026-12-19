import Link from "next/link";
import { Suspense } from "react";
import { z } from "zod";
import { getSessionUser } from "@/lib/invite-session";
import { eventTitle, getInviteStats } from "@/lib/invites";
import { InviteForm } from "./invite-form";

export default function InviteHome({ searchParams }: PageProps<"/invite">) {
  return (
    <main className="mx-auto max-w-xl p-6">
      <Link href="/" className="text-sm underline">
        ← Back to the map
      </Link>
      <h1 className="mt-4 text-xl font-semibold">Invite friends</h1>
      <Suspense fallback={<p className="mt-4 text-sm text-neutral-500 dark:text-neutral-400">Loading…</p>}>
        <Content searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function Content({ searchParams }: { searchParams: Promise<{ eventId?: string | string[] }> }) {
  const user = await getSessionUser();
  if (!user) return <p className="mt-4 text-sm text-neutral-600 dark:text-neutral-400">Sign in on the map page to invite friends.</p>;
  const { eventId: rawEventId } = await searchParams;
  const parsedId = z.uuid().safeParse(rawEventId);
  const title = parsedId.success ? await eventTitle(parsedId.data) : null;
  const eventId = title ? parsedId.data : undefined;
  const stats = await getInviteStats(user.id);
  return (
    <>
      <InviteForm eventId={eventId} eventTitle={title ?? undefined} />
      <h2 className="mt-8 text-lg font-semibold">Your invites</h2>
      <dl className="mt-3 grid grid-cols-4 gap-3 text-center">
        {[
          ["Sent", stats.sent],
          ["Opened", stats.opened],
          ["Accepted", stats.accepted],
          ["Brought to events", stats.broughtTotal],
        ].map(([label, n]) => (
          <div key={label} className="rounded border p-3">
            <dd className="text-2xl font-semibold">{n}</dd>
            <dt className="text-xs text-neutral-500 dark:text-neutral-400">{label}</dt>
          </div>
        ))}
      </dl>
      {stats.brought.length > 0 ? (
        <ul className="mt-4 divide-y rounded border text-sm">
          {stats.brought.map((b) => (
            <li key={b.eventId} className="flex justify-between p-3">
              <span>{b.title}</span>
              <span className="text-neutral-600 dark:text-neutral-400">
                {b.people} {b.people === 1 ? "person" : "people"}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-4 text-sm text-neutral-500 dark:text-neutral-400">
          Counts here are friends who tapped &ldquo;going&rdquo; through your link. We can&apos;t tell who actually
          showed up.
        </p>
      )}
    </>
  );
}
