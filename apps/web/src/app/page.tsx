import { headers } from "next/headers";
import Link from "next/link";
import { cache, Suspense } from "react";
import { AccountMenu } from "@/components/account-menu";
import { EventMap } from "@/components/event-map";
import { SignInButton, SignOutButton } from "@/components/user-menu";
import { auth, googleConfigured } from "@/lib/auth";

export default function Home() {
  return (
    <div className="flex h-dvh flex-col">
      {/* Phones give this space to the map: the account button there holds the same links. */}
      <header className="hidden items-center justify-between border-b px-4 py-2 md:flex">
        <h1 className="text-lg font-semibold">Event Discovery</h1>
        <nav className="flex items-center gap-4">
          <Link href="/invite" className="whitespace-nowrap text-sm underline-offset-2 hover:underline">
            Invite friends
          </Link>
          <Suspense fallback={<span className="text-sm text-neutral-400">…</span>}>
            <UserMenu />
          </Suspense>
        </nav>
      </header>
      <main className="min-h-0 flex-1">
        <h1 className="sr-only md:hidden">Event Discovery</h1>
        <EventMap
          account={
            <Suspense fallback={<span className="block h-11 w-11 rounded-full border bg-white dark:bg-neutral-900" />}>
              <PhoneAccount />
            </Suspense>
          }
        />
      </main>
    </div>
  );
}

/** Shared by the desktop header and the phone account button, so one page load checks the session once. */
const getUserName = cache(async () => {
  const session = await auth.api.getSession({ headers: await headers() });
  return session?.user.name ?? null;
});

async function UserMenu() {
  const name = await getUserName();
  return name === null ? <SignInButton enabled={googleConfigured} /> : <SignOutButton name={name} />;
}

async function PhoneAccount() {
  return <AccountMenu name={await getUserName()} signInEnabled={googleConfigured} />;
}
