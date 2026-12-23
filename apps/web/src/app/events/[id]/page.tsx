import { findEventById } from "@event-discovery/db";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache, Suspense } from "react";
import { eventTitle, formatWhen, SITE_TITLE } from "@/components/event-format";
import { Discovery, HomeShell } from "@/components/home-shell";
import { getDb } from "@/lib/db";
import { formatPlace } from "@/lib/invite-event";
import { eventIdSchema } from "@/lib/personal";

/** Shared by the page and its metadata, so one request makes one query. */
const getEvent = cache(async (id: string) =>
  eventIdSchema.safeParse(id).success ? findEventById(getDb(), id) : null,
);

/** What a shared link shows in a message: title, date and venue. */
export async function generateMetadata({ params }: PageProps<"/events/[id]">): Promise<Metadata> {
  const event = await getEvent((await params).id);
  if (!event) return { title: `Event not found · ${SITE_TITLE}`, robots: { index: false } };
  const title = eventTitle(event);
  const description = [formatWhen(event.startsAt, event.endsAt), formatPlace(event)].filter(Boolean).join(" · ");
  const images = event.imageUrl ? [event.imageUrl] : undefined;
  return {
    title: `${title} · ${SITE_TITLE}`,
    description,
    openGraph: { title, description, siteName: SITE_TITLE, type: "website", images },
    twitter: { card: images ? "summary_large_image" : "summary", title, description, images },
  };
}

export default function EventPage({ params }: PageProps<"/events/[id]">) {
  return (
    <HomeShell>
      <Suspense fallback={<p className="p-6 text-neutral-600 dark:text-neutral-400">Loading event…</p>}>
        <OpenEvent params={params} />
      </Suspense>
    </HomeShell>
  );
}

async function OpenEvent({ params }: { params: Promise<{ id: string }> }) {
  const event = await getEvent((await params).id);
  if (!event) notFound();
  return <Discovery initialEvent={event} />;
}
