import { Suspense } from "react";
import { googleConfigured } from "@/lib/auth";
import { TOKEN_PATTERN } from "@/lib/invite-links";
import { getSessionUser } from "@/lib/invite-session";
import { getInviteByToken, markOpened } from "@/lib/invites";
import { AcceptPanel } from "./accept-panel";

export default function InvitePage({ params }: PageProps<"/invite/[token]">) {
  return (
    <main className="mx-auto max-w-md p-6">
      <Suspense fallback={<p className="text-sm text-neutral-500 dark:text-neutral-400">Loading invite…</p>}>
        <InviteBody params={params} />
      </Suspense>
    </main>
  );
}

async function InviteBody({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const invite = TOKEN_PATTERN.test(token) ? await getInviteByToken(token) : null;
  if (!invite) {
    return (
      <>
        <h1 className="text-xl font-semibold">Invite not found</h1>
        <p className="mt-2 text-sm text-neutral-600 dark:text-neutral-400">This link is invalid or was removed.</p>
      </>
    );
  }
  const user = await getSessionUser();
  await markOpened(invite.id, user?.id);
  const own = user?.id === invite.inviterId;

  return (
    <>
      <h1 className="text-xl font-semibold">
        {invite.inviterName} invited you{invite.eventTitle ? ` to ${invite.eventTitle}` : " to Event Discovery"}
      </h1>
      <p className="mt-2 text-sm text-neutral-600 dark:text-neutral-400">
        Find events near you on a map, filter by category and date, and see what your friends are going to.
      </p>
      <div className="mt-6">
        {own ? (
          <p className="text-sm text-neutral-500 dark:text-neutral-400">This is your own invite link. Share it with a friend.</p>
        ) : (
          <AcceptPanel
            token={token}
            signedIn={Boolean(user)}
            signInEnabled={googleConfigured}
            hasEvent={Boolean(invite.eventId)}
          />
        )}
      </div>
    </>
  );
}
