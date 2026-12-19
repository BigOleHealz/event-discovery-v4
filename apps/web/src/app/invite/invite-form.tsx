"use client";

import { useState } from "react";

type EmailResult = { recipient: string; sent: boolean };

export function InviteForm({ eventId, eventTitle }: { eventId?: string; eventTitle?: string }) {
  const [emails, setEmails] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const field = "rounded border px-3 py-2 text-sm";
  const button = "rounded bg-neutral-900 px-3 py-2 text-sm text-white hover:bg-neutral-700 disabled:opacity-50 dark:bg-neutral-100 dark:text-neutral-900 dark:hover:bg-neutral-300";

  async function post(body: object) {
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch("/api/invites", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ eventId, ...body }),
      });
      const data = await res.json();
      if (!res.ok) setMessage(data.error ?? "Something went wrong");
      return res.ok ? data : null;
    } finally {
      setBusy(false);
    }
  }

  async function sendEmails() {
    const recipients = emails.split(/[\s,;]+/).filter(Boolean);
    const data = await post({ channel: "email", recipients });
    if (!data) return;
    const failed = (data.results as EmailResult[]).filter((r) => !r.sent).map((r) => r.recipient);
    setMessage(failed.length ? `Could not send to: ${failed.join(", ")}` : "Sent!");
    if (!failed.length) setEmails("");
  }

  async function shareLink(channel: "sms" | "link") {
    const data = await post({ channel });
    if (!data) return;
    if (channel === "sms") {
      window.location.href = data.smsHref; // opens the phone's messaging app
    } else if (navigator.share) {
      await navigator.share({ text: data.text }).catch(() => {});
    } else {
      await navigator.clipboard.writeText(data.url);
      setMessage("Link copied. Each link tracks one invite, so make a new one per friend.");
    }
  }

  return (
    <div className="mt-4 flex flex-col gap-4">
      {eventTitle ? <p className="text-sm">Inviting friends to <strong>{eventTitle}</strong></p> : null}
      <div className="flex flex-col gap-2">
        <label className="text-sm font-medium" htmlFor="emails">
          Email (up to 10, separated by commas)
        </label>
        <textarea
          id="emails"
          className={field}
          rows={2}
          value={emails}
          onChange={(e) => setEmails(e.target.value)}
          placeholder="friend@example.com"
        />
        <button type="button" className={button} disabled={busy || !emails.trim()} onClick={sendEmails}>
          Send email invites
        </button>
      </div>
      <div className="flex gap-2">
        <button type="button" className={button} disabled={busy} onClick={() => shareLink("sms")}>
          Text a friend
        </button>
        <button type="button" className={button} disabled={busy} onClick={() => shareLink("link")}>
          Share a link
        </button>
      </div>
      {message ? <p className="text-sm text-neutral-700 dark:text-neutral-300">{message}</p> : null}
    </div>
  );
}
