import { headers } from "next/headers";
import Link from "next/link";
import { Suspense } from "react";
import { EventMap } from "@/components/event-map";
import { SignInButton, SignOutButton } from "@/components/user-menu";
import { auth, googleConfigured } from "@/lib/auth";

export default function Home() {
  return (
    <div className="flex h-dvh flex-col">
      <header className="flex items-center justify-between border-b px-4 py-2">
        <h1 className="text-base font-semibold sm:text-lg">Event Discovery</h1>
        <nav className="flex items-center gap-3 sm:gap-4">
          <Link href="/invite" className="whitespace-nowrap text-sm underline-offset-2 hover:underline">
            Invite friends
          </Link>
          <Suspense fallback={<span className="text-sm text-neutral-400">…</span>}>
            <UserMenu />
          </Suspense>
        </nav>
      </header>
      <main className="min-h-0 flex-1">
        <EventMap />
      </main>
    </div>
  );
}

async function UserMenu() {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) return <SignInButton enabled={googleConfigured} />;
  return <SignOutButton name={session.user.name} />;
}
