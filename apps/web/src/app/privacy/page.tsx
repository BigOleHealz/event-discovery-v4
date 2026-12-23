import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { SITE_TITLE } from "@/components/event-format";

/**
 * Every statement here describes what the code does. When a change affects what is collected, stored,
 * shown to others or sent to another company, update the text and the date in the same pull request.
 */
const UPDATED = "December 23, 2026";
/** The owner chooses this. Don't publish the page without it. */
const CONTACT_EMAIL: string | null = null;

export const metadata: Metadata = {
  title: `Privacy policy · ${SITE_TITLE}`,
  description: "What Event Discovery collects, why, who receives it, and how to have it deleted.",
};

export default function PrivacyPage() {
  return (
    <main className="mx-auto w-full max-w-2xl px-4 pt-2 pb-[max(2rem,env(safe-area-inset-bottom))] leading-relaxed break-words md:p-6">
      <Link href="/" className="inline-flex min-h-11 items-center text-sm underline">
        ← Back to the map
      </Link>
      <h1 className="mt-2 text-2xl font-semibold">Privacy policy</h1>
      <p className="mt-1 text-sm text-neutral-600 dark:text-neutral-400">Last updated {UPDATED}</p>
      <p className="mt-4">
        Event Discovery shows events near you on a map and lets you invite friends to them. This page says what
        information the site uses, who receives it, and how to have it deleted.
      </p>

      <Section title="The short version">
        <List>
          <li>You can browse events without an account.</li>
          <li>We have no ads, we don&apos;t use analytics or advertising trackers, and we don&apos;t sell your information.</li>
          <li>We don&apos;t save your location to your account.</li>
          <li>
            You can <DeleteLink>delete your account</DeleteLink> and its information yourself, at any time.
          </li>
        </List>
      </Section>

      <Section title="When you sign in with Google">
        <p>
          Google gives us your name, email address, profile picture link and an ID for your Google account. We never see
          your Google password, and we don&apos;t ask for access to your Gmail, contacts, calendar or files.
        </p>
        <p>
          We store these to recognize you when you come back, and we use your name in the invites you send. We also
          store the IP address and browser type of each sign-in, which the sign-in system records with your session.
        </p>
        <p>
          Google also sends codes that confirm it was you. We use them only while you sign in and don&apos;t store them.
          If you last signed in before December 23, 2026, we may still have older codes, which are removed the next time
          you sign in.
        </p>
      </Section>

      <Section title="What you save">
        <p>If you&apos;re signed in, we store:</p>
        <List>
          <li>the events you mark as &ldquo;going&rdquo; or &ldquo;interested&rdquo;</li>
          <li>the kinds of events and the artists you pick</li>
          <li>the invites you create, and when they are shared, opened and accepted</li>
        </List>
        <p>
          We use your picks and the events you mark to suggest events under &ldquo;For you&rdquo;, and invites to show
          you how many friends opened them, accepted, and are going.
        </p>
      </Section>

      <Section title="Your location and searches">
        <p>
          Your browser asks before it shares your location. If you agree, we use it to center the map and find events
          near you. If you say no, or you&apos;re far from Philadelphia, the map starts there instead.
        </p>
        <p>
          The area you&apos;re looking at, which can be centered on you, and what you search for are sent to our server
          to find events. We don&apos;t save them to your account or keep a history of where you&apos;ve been. Our
          hosting company&apos;s technical logs may include them for a time.
        </p>
        <p>
          When you search for a place, our server sends the words you typed to Google to find it. We keep the result for
          up to 30 days to answer the same search again, without a record of who searched.
        </p>
      </Section>

      <Section title="Invites and what other people see">
        <List>
          <li>Anyone who opens your invite link sees your name and the event.</li>
          <li>
            If you accept a friend&apos;s invite, they see that it was accepted and the number of people going through
            their invites. We don&apos;t show them your name, but if they invited only you, they can tell.
          </li>
          <li>
            If you invite someone by email, we store the address you enter and use it to send that invite. We
            don&apos;t add it to a mailing list.
          </li>
          <li>If you text or share a link, that happens in your own apps. We don&apos;t see who you send it to.</li>
        </List>
      </Section>

      <Section title="Cookies and browser storage">
        <p>
          We use cookies only to sign you in and keep you signed in. If you tap &ldquo;going&rdquo; before signing in,
          your browser tab remembers that tap so we can finish it afterward. Google Maps may also store information in
          your browser.
        </p>
      </Section>

      <Section title="Companies that help run the site">
        <List>
          <li>
            <strong>Google</strong> provides sign-in, the map and place search. The map loads from Google whether or not
            you sign in, so Google receives your IP address and the area you view. Your use of the map is covered by the{" "}
            <Out href="https://policies.google.com/privacy">Google Privacy Policy</Out> and the{" "}
            <Out href="https://maps.google.com/help/terms_maps/">Google Maps terms</Out>.
          </li>
          <li>
            <strong>Vercel</strong> hosts the site and handles every request to it, including your IP address.
          </li>
          <li>
            <strong>Neon</strong> hosts our database, in the United States.
          </li>
          <li>
            <strong>Resend</strong> delivers invite emails, so it receives the address and the message when you invite
            someone by email.
          </li>
        </List>
        <p>
          Apart from these companies and what invites show, we don&apos;t give your information, including what we get
          from Google, to anyone unless the law requires it. We don&apos;t use it to train AI. Ticket and venue links lead to other sites with their own policies.
        </p>
      </Section>

      <Section title="How we protect it">
        <p>
          Connections to the site are encrypted, and access to the database is restricted. No website can promise perfect
          security.
        </p>
      </Section>

      <Section title="Keeping and deleting your information">
        <p>
          We keep your account and what you&apos;ve saved until you delete your account. You can change your picks and
          your &ldquo;going&rdquo; or &ldquo;interested&rdquo; answers on the site at any time.
        </p>
        <p>
          To <DeleteLink>delete your account</DeleteLink>, choose &ldquo;Delete account&rdquo; in the account menu on a
          phone, or at the top of the page on a computer. This deletes your name, email address, sign-in details, picks,
          &ldquo;going&rdquo; and &ldquo;interested&rdquo; answers, and the invites you sent, and removes your address from
          invites that friends emailed to you. It can&apos;t be undone.
        </p>
        <p>
          Links you shared stop working, but friends who said they&apos;re going stay marked as going. If you accepted a
          friend&apos;s invite, they still see that someone accepted it.
        </p>
        <p>
          If someone invited you by email and you don&apos;t have an account, email <Contact /> to have your address
          deleted. You can also write to us to see or correct your information.
        </p>
        <p>
          You can also remove the site&apos;s access in your{" "}
          <Out href="https://myaccount.google.com/connections">Google Account</Out>. That doesn&apos;t delete what we
          have stored, so delete your account here too.
        </p>
      </Section>

      <Section title="Changes and questions">
        <p>
          If this policy changes, we&apos;ll update this page and the date at the top. Send questions to <Contact />.
        </p>
      </Section>
    </main>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-8 space-y-3">
      <h2 className="text-lg font-semibold">{title}</h2>
      {children}
    </section>
  );
}

function List({ children }: { children: ReactNode }) {
  return <ul className="list-disc space-y-2 pl-5">{children}</ul>;
}

function Out({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className="underline">
      {children}
    </a>
  );
}

function DeleteLink({ children }: { children: ReactNode }) {
  return (
    <Link href="/account/delete" className="underline">
      {children}
    </Link>
  );
}

function Contact() {
  if (!CONTACT_EMAIL) return <mark>[contact address to be added]</mark>;
  return (
    <a href={`mailto:${CONTACT_EMAIL}`} className="underline">
      {CONTACT_EMAIL}
    </a>
  );
}
