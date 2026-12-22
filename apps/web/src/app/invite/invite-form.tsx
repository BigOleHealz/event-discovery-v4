"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import type { PreparedInvite } from "@/lib/invite-links";
import { LinkToCopy } from "./copy-link";
import { MUTED, PRIMARY, SECONDARY } from "./ui";

type EmailResult = { recipient: string; sent: boolean };

const FAILED = "Something went wrong. Check your connection and try again.";

async function post<T>(path: string, body: object, keepalive = false): Promise<{ data?: T; error?: string }> {
  try {
    const res = await fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      keepalive,
    });
    const data = await res.json();
    return res.ok ? { data } : { error: data.error ?? FAILED };
  } catch {
    return { error: FAILED };
  }
}

/** `emailNotice` explains why email is unavailable, or is null when it works. */
export function InviteForm({ eventId, emailNotice }: { eventId?: string; emailNotice: string | null }) {
  const router = useRouter();
  const [link, setLink] = useState<PreparedInvite | null>(null);
  const [linkError, setLinkError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [linkToCopy, setLinkToCopy] = useState<string | null>(null);
  const [emailOpen, setEmailOpen] = useState(false);
  const [emails, setEmails] = useState("");
  const [sending, setSending] = useState(false);
  const sharing = useRef(false);

  // Fetched before any tap: iPhones can refuse to open the share menu once a request has come between.
  const prepare = useCallback(async () => {
    const { data, error } = await post<PreparedInvite>("/api/invites", { channel: "link", eventId });
    setLink(data ?? null);
    setLinkError(error ?? null);
  }, [eventId]);

  useEffect(() => {
    void (async () => prepare())();
  }, [prepare]);

  /** Counts the link as sent, then gets a fresh one, because each link tracks one friend. */
  async function finishShare(shared: PreparedInvite, channel: "sms" | "link") {
    setLink(null);
    // `keepalive`: the phone may be switching to the texting app.
    await post(`/api/invites/${shared.token}/shared`, { channel }, true);
    await prepare();
    router.refresh(); // the counts below
  }

  async function share() {
    if (!link || sharing.current) return;
    sharing.current = true;
    setMessage(null);
    setLinkToCopy(null);
    try {
      if (navigator.share) {
        await navigator.share({ text: link.text });
        setMessage("Shared. Each link tracks one friend, so share again for the next one.");
      } else {
        await navigator.clipboard.writeText(link.url);
        setMessage("Link copied. Each link tracks one friend, so copy a new one for the next.");
      }
      await finishShare(link, "link");
    } catch (e) {
      // Closing the share menu is not an error, and the link stays unsent.
      if (!(e instanceof DOMException && e.name === "AbortError")) setLinkToCopy(link.url);
    } finally {
      sharing.current = false;
    }
  }

  async function sendEmails() {
    setSending(true);
    setMessage(null);
    const recipients = emails.split(/[\s,;]+/).filter(Boolean);
    const { data, error } = await post<{ results: EmailResult[] }>("/api/invites", { channel: "email", eventId, recipients });
    setSending(false);
    if (!data) return setMessage(error ?? FAILED);
    const failed = data.results.filter((r) => !r.sent).map((r) => r.recipient);
    setMessage(failed.length ? `Could not send to: ${failed.join(", ")}` : "Sent!");
    setEmails(failed.join(", "));
    router.refresh();
  }

  return (
    <div className="mt-4 flex flex-col gap-3">
      <div className="flex flex-col gap-3 md:flex-row">
        <button type="button" className={PRIMARY} disabled={!link} onClick={share}>
          Share invite link
        </button>
        {link ? (
          // We can't see whether the text was sent, so the tap counts.
          <a className={SECONDARY} href={link.smsHref} onClick={() => void finishShare(link, "sms")}>
            Text a friend
          </a>
        ) : (
          <button type="button" className={SECONDARY} disabled>
            Text a friend
          </button>
        )}
      </div>
      <button
        type="button"
        className={`${SECONDARY} md:hidden`}
        aria-expanded={emailOpen}
        aria-controls="email-invites"
        onClick={() => setEmailOpen((o) => !o)}
      >
        Email instead
      </button>
      {/* Behind a tap on phones, always open on desktop, where it comes first as it always has. */}
      <div id="email-invites" className={`${emailOpen ? "flex" : "hidden"} flex-col gap-2 md:-order-1 md:flex`}>
        {emailNotice ? (
          <p className={`text-sm ${MUTED}`}>{emailNotice}</p>
        ) : (
          <>
            <label className="text-sm font-medium" htmlFor="emails">
              Email (up to 10, separated by commas)
            </label>
            <textarea
              id="emails"
              className="rounded-lg border border-neutral-400 px-3 py-2 text-base dark:border-neutral-600 md:text-sm"
              rows={2}
              inputMode="email"
              autoCapitalize="none"
              autoCorrect="off"
              value={emails}
              onChange={(e) => setEmails(e.target.value)}
              placeholder="friend@example.com"
            />
            <button type="button" className={SECONDARY} disabled={sending || !emails.trim()} onClick={sendEmails}>
              {sending ? "Sending…" : "Send email invites"}
            </button>
          </>
        )}
      </div>
      {linkToCopy && <LinkToCopy url={linkToCopy} />}
      <div role="status" className="text-sm">
        {message}
        {linkError && (
          <>
            {linkError}{" "}
            <button type="button" className="min-h-11 px-1 underline" onClick={() => void prepare()}>
              Try again
            </button>
          </>
        )}
      </div>
    </div>
  );
}
