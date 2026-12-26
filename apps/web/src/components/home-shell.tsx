import type { EventDetails } from "@event-discovery/db/types";
import Link from "next/link";
import { cache, Suspense, type ReactNode } from "react";
import { googleConfigured } from "@/lib/auth";
import { getSessionUser } from "@/lib/invite-session";
import { AccountMenu } from "./account-menu";
import { EventMap } from "./event-map";
import { SignInButton, SignOutButton } from "./user-menu";

/** The frame shared by the home page and each event's page. */
export function HomeShell({ children }: { children: ReactNode }) {
  return (
    <div className="flex h-dvh flex-col">
      {/* Phones give this space to the map: the account button there holds the same links. */}
      <header className="hidden items-center justify-between border-b px-4 py-2 md:flex">
        <h1 className="text-lg font-semibold">Event Discovery</h1>
        <nav className="flex items-center gap-4">
          <Link href="/my-events" className="whitespace-nowrap text-sm underline-offset-2 hover:underline">
            My events
          </Link>
          <Link href="/invite" className="whitespace-nowrap text-sm underline-offset-2 hover:underline">
            Invite friends
          </Link>
          <Link href="/privacy" className="whitespace-nowrap text-sm underline-offset-2 hover:underline">
            Privacy
          </Link>
          <Suspense fallback={<span className="text-sm text-neutral-400">…</span>}>
            <UserMenu />
          </Suspense>
        </nav>
      </header>
      <main className="min-h-0 flex-1">
        <h1 className="sr-only md:hidden">Event Discovery</h1>
        {children}
      </main>
    </div>
  );
}

/** The map and list, optionally starting with one event open. */
export function Discovery({ initialEvent }: { initialEvent?: EventDetails }) {
  return (
    <EventMap
      initialEvent={initialEvent}
      account={
        <Suspense fallback={<span className="block h-11 w-11 rounded-full border bg-white dark:bg-neutral-900" />}>
          <PhoneAccount />
        </Suspense>
      }
    />
  );
}

/** Shared by the desktop header and the phone account button, so one page load checks the session once. */
const getUserName = cache(async () => (await getSessionUser())?.name ?? null);

async function UserMenu() {
  const name = await getUserName();
  return name === null ? <SignInButton enabled={googleConfigured} /> : <SignOutButton name={name} />;
}

async function PhoneAccount() {
  return <AccountMenu name={await getUserName()} signInEnabled={googleConfigured} />;
}
