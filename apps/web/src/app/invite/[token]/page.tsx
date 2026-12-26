import { getRsvp } from "@event-discovery/db";
import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { cache, Suspense } from "react";
import { formatPrice, formatWhen, SITE_DESCRIPTION, SITE_TITLE } from "@/components/event-format";
import { googleConfigured } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { isInAppBrowser } from "@/lib/in-app-browser";
import {
  CLOSED_EVENT_NOTICE,
  formatInviteWhen,
  formatPlace,
  inviteEventState,
  mapsHref,
  type InviteEvent,
} from "@/lib/invite-event";
import { TOKEN_PATTERN } from "@/lib/invite-links";
import { getSessionUser } from "@/lib/invite-session";
import { getInviteByToken, markOpened } from "@/lib/invites";
import { isLinkPreview } from "@/lib/link-preview";
import { CopyLinkButton } from "../copy-link";
import { PrivacyLink } from "../privacy-link";
import { MUTED } from "../ui";
import { Accepted, FriendActions } from "./friend-actions";

/** Shared by the page and its metadata, so one request makes one query. */
const getInvite = cache(async (token: string) => (TOKEN_PATTERN.test(token) ? getInviteByToken(token) : null));

/** What the link shows in a message, before the friend taps it. The sender's name stays on the page itself. */
export async function generateMetadata({ params }: PageProps<"/invite/[token]">): Promise<Metadata> {
  const robots = { index: false };
  const invite = await getInvite((await params).token);
  if (!invite) return { title: `Invite not found · ${SITE_TITLE}`, robots };
  const { event } = invite;
  const name = event?.title ?? invite.eventTitle;
  const title = name ? `You're invited: ${name}` : `You're invited to ${SITE_TITLE}`;
  const closed = event ? inviteEventState(event, new Date()) : null;
  const description = !event
    ? SITE_DESCRIPTION
    : closed && closed !== "open"
      ? CLOSED_EVENT_NOTICE[closed]
      : [formatWhen(event.startsAt.toISOString(), event.endsAt?.toISOString() ?? null), formatPlace(event)].filter(Boolean).join(" · ");
  return {
    title,
    description,
    robots,
    openGraph: { title, description, siteName: SITE_TITLE, type: "website" },
    twitter: { card: "summary", title, description },
  };
}

export default function InvitePage({ params }: PageProps<"/invite/[token]">) {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col px-4 pt-10 md:block md:min-h-0 md:p-6">
      <Suspense fallback={<p className={`text-sm ${MUTED}`}>Loading invite…</p>}>
        <InviteBody params={params} />
      </Suspense>
    </main>
  );
}

async function InviteBody({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const user = await getSessionUser();
  const invite = await getInvite(token);
  if (!invite) {
    return (
      <>
        <h1 className="text-2xl font-semibold">Invite not found</h1>
        <p className={`mt-2 ${MUTED}`}>This link is invalid or was removed.</p>
        <Actions />
      </>
    );
  }
  if (!isLinkPreview((await headers()).get("user-agent"))) await markOpened(invite.id, user?.id);

  const { event } = invite;
  const now = new Date();
  // A remembered title with no event means the event was deleted.
  const title = event?.title ?? invite.eventTitle;
  const state = event ? inviteEventState(event, now) : null;
  const closed =
    state && state !== "open" ? CLOSED_EVENT_NOTICE[state] : !event && title ? "This event is no longer listed." : null;

  let action: React.ReactNode;
  if (user?.id === invite.inviterId) {
    action = (
      <p className={`text-center text-sm ${MUTED}`}>This is your own invite link. Share it with a friend.</p>
    );
  } else if (closed) {
    action = null;
  } else if (user && (event ? (await getRsvp(getDb(), user.id, event.id)) === "going" : invite.acceptedUserId === user.id)) {
    action = <Accepted hasEvent={Boolean(event)} />;
  } else if (!user && !googleConfigured) {
    action = <p className={`text-center text-sm ${MUTED}`}>Google sign-in is not configured.</p>;
  } else if (!user && isInAppBrowser((await headers()).get("user-agent"))) {
    action = (
      <>
        <p className="text-sm">
          To say you&apos;re going, open this page in Safari or Chrome. Google doesn&apos;t allow sign-in inside other
          apps.
        </p>
        <CopyLinkButton path={`/invite/${token}`} />
      </>
    );
  } else {
    action = <FriendActions token={token} signedIn={Boolean(user)} hasEvent={Boolean(event)} />;
  }

  return (
    <>
      <h1>
        <span className={`block ${MUTED}`}>{invite.inviterName} invited you to</span>
        <span className="mt-1 block text-3xl font-semibold break-words md:text-2xl">{title ?? "Event Discovery"}</span>
      </h1>
      {closed && <p className="mt-4 rounded-xl bg-amber-100 p-3 font-medium text-amber-950 dark:bg-amber-950 dark:text-amber-100">{closed}</p>}
      {event ? (
        <EventFacts event={event} now={now} />
      ) : (
        !title && (
          <p className={`mt-4 ${MUTED}`}>
            Find events near you on a map, filter by category and date, and invite friends along.
          </p>
        )
      )}
      <Actions>{action}</Actions>
    </>
  );
}

function EventFacts({ event, now }: { event: InviteEvent; now: Date }) {
  const place = formatPlace(event);
  const price = formatPrice(event);
  return (
    <dl className="mt-5 space-y-3">
      <div>
        <dt className="sr-only">When</dt>
        <dd className="font-semibold">{formatInviteWhen(event.startsAt, now)}</dd>
      </div>
      <div>
        <dt className="sr-only">Where</dt>
        <dd>
          {place && <span className="block break-words">{place}</span>}
          <a
            href={mapsHref(event)}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-11 items-center underline"
          >
            See it on a map
          </a>
        </dd>
      </div>
      {price && (
        <div>
          <dt className="sr-only">Price</dt>
          <dd>{price}</dd>
        </div>
      )}
    </dl>
  );
}

/** Held at the bottom of a phone screen, above the home bar. In the page's flow on desktop. */
function Actions({ children }: { children?: React.ReactNode }) {
  return (
    <div className="sticky bottom-0 -mx-4 mt-auto flex flex-col gap-2 border-t border-neutral-300 bg-background px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] dark:border-neutral-700 md:static md:mx-0 md:mt-6 md:border-0 md:px-0">
      {children}
      <Link href="/" className="flex min-h-11 items-center justify-center underline">
        See other events nearby
      </Link>
      <PrivacyLink />
    </div>
  );
}
