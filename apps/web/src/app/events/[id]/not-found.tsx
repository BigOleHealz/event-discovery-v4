import Link from "next/link";

export default function EventNotFound() {
  return (
    <main className="mx-auto w-full max-w-md px-4 pt-10">
      <h1 className="text-2xl font-semibold">Event not found</h1>
      <p className="mt-2 text-neutral-600 dark:text-neutral-400">
        This link is wrong, or the event is no longer listed.
      </p>
      <Link
        href="/"
        className="mt-6 flex min-h-12 items-center justify-center rounded-xl bg-neutral-900 px-4 font-semibold text-white dark:bg-neutral-100 dark:text-neutral-900"
      >
        See events on the map
      </Link>
    </main>
  );
}
